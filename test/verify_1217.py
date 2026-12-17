#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""calc.wishwifi.com 2027 계산기 3종 추가 검증 (계산 로직 + HTML/링크 정적 검사).

실행: python3 calc-wishwifi/test/verify_1217.py
- QuickJS로 assets/app.js를 실행해 순수 계산 함수와 DOM 배선을 검증
- 3개 신규 페이지의 구조·링크·애드센스·공유 바·JSON-LD·ID 매칭을 검사
- 기존 페이지 내비·푸터, index 카드, sitemap.xml, llms.txt 갱신 여부를 검사
"""
import os, re, sys, json, html, math
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

import quickjs

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
APP_JS = open(os.path.join(ROOT, "assets", "app.js"), encoding="utf-8").read()

PASS = 0
FAIL = 0
FAILS = []


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
    else:
        FAIL += 1
        FAILS.append(f"{name} {detail}".strip())
        print("FAIL:", name, detail)


def approx(a, b, tol=1e-6):
    return abs(a - b) <= tol


def js_ctx_no_dom():
    ctx = quickjs.Context()
    ctx.eval("var window = {}; var Intl = { NumberFormat: function(){ this.format=function(n){ return String(n); }; } };")
    ctx.eval(APP_JS)
    return ctx


CTX = js_ctx_no_dom()


def js_call(expr):
    return json.loads(CTX.eval("JSON.stringify(" + expr + ")"))


# ---------------------------------------------------------------
# 1) 순수 계산 로직 테스트 (독립 Python 참조식과 대조)
# ---------------------------------------------------------------
def ref_year_end(gross, rent_self, rent_spouse, spouse_gross, academy, school_edu, children,
                 parental_monthly, parental_months, hometown):
    cap = 1000
    rate_s = 0.17 if gross <= 5500 else (0.15 if gross <= 8000 else 0.0)
    rate_p = 0.17 if spouse_gross <= 5500 else (0.15 if spouse_gross <= 8000 else 0.0)
    own = min(rent_self, cap)
    couple = rent_spouse > 0
    if couple:
        excess = max(0.0, own + rent_spouse - cap)
        spouse_rent = max(0.0, rent_spouse - excess)
    else:
        spouse_rent = 0.0
    own_applied = own if 0 < gross <= 8000 else 0.0
    spouse_applied = spouse_rent if (couple and 0 < spouse_gross <= 8000) else 0.0
    rent_credit = own_applied * 10000 * rate_s + spouse_applied * 10000 * rate_p
    edu_room = max(0.0, 300 - school_edu)
    academy_applied = min(academy, edu_room)
    academy_credit = academy_applied * 10000 * 0.15
    if children <= 0:
        child_credit = 0
    elif children == 1:
        child_credit = 250000
    else:
        child_credit = 250000 + 300000 + (children - 2) * 400000
    limit = sum(250 if i <= 3 else (200 if i <= 6 else 160) for i in range(1, parental_months + 1))
    excess_parental = max(0.0, parental_monthly * parental_months - limit)
    hw = min(hometown, 2000) * 10000
    if hw <= 100000:
        hi = hw * 100 / 110
    elif hw <= 200000:
        hi = 100000 * 100 / 110 + (hw - 100000) * 0.40
    else:
        hi = 100000 * 100 / 110 + 100000 * 0.40 + (hw - 200000) * 0.15
    hl = hi * 0.10
    home_credit = hi + hl
    return {
        "rentCredit": rent_credit, "rentCreditSelf": own_applied * 10000 * rate_s,
        "rentCreditSpouse": spouse_applied * 10000 * rate_p,
        "academyCredit": academy_credit, "academyApplied": academy_applied, "eduRoom": edu_room,
        "childCredit": child_credit, "parentalLimit": limit, "parentalExcess": excess_parental,
        "homeCredit": home_credit, "homeIncome": hi, "homeLocal": hl,
        "totalCredit": rent_credit + academy_credit + child_credit + home_credit,
    }


YE_CASES = [
    ("default", dict(gross=5000, rentSelf=600, rentSpouse=0, spouseGross=5000, academy=120, schoolEdu=100,
                     children=2, parentalMonthly=200, parentalMonths=6, hometown=20)),
    ("weekend_couple", dict(gross=5000, rentSelf=600, rentSpouse=600, spouseGross=5000, academy=200, schoolEdu=100,
                            children=3, parentalMonthly=250, parentalMonths=12, hometown=20)),
    ("high_income", dict(gross=9000, rentSelf=600, rentSpouse=300, spouseGross=6000, academy=0, schoolEdu=0,
                         children=1, parentalMonthly=100, parentalMonths=8, hometown=30)),
    ("academy_cap", dict(gross=4000, rentSelf=500, rentSpouse=0, spouseGross=5000, academy=100, schoolEdu=250,
                         children=4, parentalMonthly=160, parentalMonths=12, hometown=10)),
    ("hometown_100", dict(gross=5500, rentSelf=1000, rentSpouse=0, spouseGross=0, academy=300, schoolEdu=0,
                          children=0, parentalMonthly=0, parentalMonths=0, hometown=100)),
    ("couple_over_cap_spouse_ineligible", dict(gross=3000, rentSelf=300, rentSpouse=900, spouseGross=9000,
                                               academy=50, schoolEdu=0, children=5, parentalMonthly=0,
                                               parentalMonths=0, hometown=2500)),
    ("zero", dict(gross=0, rentSelf=0, rentSpouse=0, spouseGross=0, academy=0, schoolEdu=0,
                  children=0, parentalMonthly=0, parentalMonths=0, hometown=0)),
]
for label, p in YE_CASES:
    arg = ("{gross:%d,rentSelf:%d,rentSpouse:%d,spouseGross:%d,academy:%d,schoolEdu:%d,children:%d,"
           "parentalMonthly:%d,parentalMonths:%d,hometown:%d}") % (
        p["gross"], p["rentSelf"], p["rentSpouse"], p["spouseGross"], p["academy"], p["schoolEdu"],
        p["children"], p["parentalMonthly"], p["parentalMonths"], p["hometown"])
    got = js_call("window.WishCalc.yearEndTax(" + arg + ")")
    ref = ref_year_end(p["gross"], p["rentSelf"], p["rentSpouse"], p["spouseGross"], p["academy"],
                       p["schoolEdu"], p["children"], p["parentalMonthly"], p["parentalMonths"], p["hometown"])
    for k, v in ref.items():
        check(f"yearEndTax[{label}].{k}", approx(got[k], v, 1e-4), f"got={got[k]} ref={v}")

# 핵심 고정값(문서·브리프 기준)
r = js_call("window.WishCalc.yearEndTax({gross:5000,rentSelf:600,rentSpouse:600,spouseGross:5000,academy:120,schoolEdu:100,children:2,parentalMonthly:200,parentalMonths:6,hometown:20})")
check("주말부부 합산 1,000만원 한도(600+400)", approx(r["rentCredit"], 1700000), str(r["rentCredit"]))
r = js_call("window.WishCalc.yearEndTax({children:1})")
check("자녀 1명 25만원", r["childCredit"] == 250000)
r = js_call("window.WishCalc.yearEndTax({children:2})")
check("자녀 2명 55만원", r["childCredit"] == 550000)
r = js_call("window.WishCalc.yearEndTax({children:3})")
check("자녀 3명 95만원", r["childCredit"] == 950000)
r = js_call("window.WishCalc.yearEndTax({hometown:20})")
check("고향사랑 20만원 → 144,000원", approx(r["homeCredit"], 144000, 1e-4), str(r["homeCredit"]))
check("고향사랑 20만원 소득세 130,909원", approx(r["homeIncome"], 130909.09, 1), str(r["homeIncome"]))
r = js_call("window.WishCalc.yearEndTax({hometown:10})")
check("고향사랑 10만원 → 100,000원", approx(r["homeCredit"], 100000, 1e-4), str(r["homeCredit"]))
r = js_call("window.WishCalc.yearEndTax({parentalMonthly:250,parentalMonths:12})")
check("육아휴직 한도 12개월 2,310만원", r["parentalLimit"] == 2310 and r["parentalExcess"] == 690, str(r))
r = js_call("window.WishCalc.yearEndTax({academy:120,schoolEdu:100})")
check("예체능 학원비 15%", approx(r["academyCredit"], 180000, 1e-4) and r["academyApplied"] == 120)

# median income
MED27 = {1: 2736042, 2: 4480645, 3: 5718091, 4: 6929885, 5: 8063019, 6: 9129201, 7: 10152665}
MED26 = {1: 2564238, 2: 4199292, 3: 5359036, 4: 6494738, 5: 7556719, 6: 8555952, 7: 9515150}
for n in range(1, 8):
    check(f"medianBase 2027 {n}인", js_call(f"window.WishCalc.medianBase(2027,{n})") == MED27[n])
    check(f"medianBase 2026 {n}인", js_call(f"window.WishCalc.medianBase(2026,{n})") == MED26[n])
check("medianBase 8인 = 11,176,129", js_call("window.WishCalc.medianBase(2027,8)") == 11176129)

for n in range(1, 8):
    base = MED27[n]
    res = js_call(f"window.WishCalc.medianIncomeCalc({n},0)")
    for key, ratio in (("livelihood", 0.32), ("medical", 0.40), ("housing", 0.48), ("education", 0.50), ("youth60", 0.60)):
        expect = math.floor(base * ratio + 0.5)
        check(f"선정기준 {n}인 {key}", res["th"][key] == expect, f"got={res['th'][key]} expect={expect}")
# 공식 발표값 대조
r = js_call("window.WishCalc.medianIncomeCalc(4,0)")
check("4인 생계 2,217,563", r["th"]["livelihood"] == 2217563, str(r["th"]["livelihood"]))
check("4인 의료 2,771,954", r["th"]["medical"] == 2771954, str(r["th"]["medical"]))
check("4인 주거 3,326,345", r["th"]["housing"] == 3326345, str(r["th"]["housing"]))
check("4인 교육 3,464,943", r["th"]["education"] == 3464943, str(r["th"]["education"]))
r = js_call("window.WishCalc.medianIncomeCalc(1,0)")
check("1인 생계 875,533", r["th"]["livelihood"] == 875533)
check("1인 의료 1,094,417", r["th"]["medical"] == 1094417)
check("1인 주거 1,313,300", r["th"]["housing"] == 1313300)
check("1인 교육 1,368,021", r["th"]["education"] == 1368021)

r = js_call("window.WishCalc.medianIncomeCalc(4,3000000)")
check("4인 300만원 비율 43.29%", approx(r["ratio"], 3000000 / 6929885 * 100, 1e-9), str(r["ratio"]))
check("4인 300만원: 생계·의료 초과, 주거·교육 대상", (not r["livelihood"]) and (not r["medical"]) and r["housing"] and r["education"])
check("4인 300만원: 청년월세 60% 이내", r["youth"] == "60")
r = js_call("window.WishCalc.medianIncomeCalc(4,2217563)")
check("4인 생계 경계값 2,217,563 대상", r["livelihood"] and r["livelihoodPay"] == 0)
r = js_call("window.WishCalc.medianIncomeCalc(4,2217564)")
check("4인 생계 2,217,564 초과", not r["livelihood"])
r = js_call("window.WishCalc.medianIncomeCalc(1,1641625)")
check("청년월세 60% 경계 1,641,625", r["youth"] == "60")
r = js_call("window.WishCalc.medianIncomeCalc(1,2000000)")
check("청년월세 60~100% 구간", r["youth"] == "100")
r = js_call("window.WishCalc.medianIncomeCalc(1,2736042)")
check("청년월세 100% 경계", r["youth"] == "100")
r = js_call("window.WishCalc.medianIncomeCalc(1,2736043)")
check("청년월세 100% 초과", r["youth"] == "none")
r = js_call("window.WishCalc.medianIncomeCalc(4,1000000)")
check("4인 100만원 생계급여 예상 지급액 1,217,563", r["livelihood"] and r["livelihoodPay"] == 2217563 - 1000000)


# net pay reference
def ref_net_pay(mode, amount, meal, deps, year):
    won = 10000
    rates = {
        2026: (0.0475, 0.03595, 0.9448 / 7.19, 0.009),
        2027: (0.05, 0.03595, 0.9994 / 7.19, 0.009),
    }[year]
    annual_gross = amount * won if mode == "annual" else amount * won * 12
    monthly = annual_gross / 12
    meal_w = min(meal * won, monthly)
    taxable = max(0.0, monthly - meal_w)
    pbase = min(max(taxable, 410000), 6590000)
    pension = math.floor(pbase * rates[0])
    health = math.floor(taxable * rates[1] / 10) * 10
    ltc = math.floor(health * rates[2] / 10) * 10
    emp = math.floor(taxable * rates[3] / 10) * 10

    def labor_ded(g):
        if g <= 5000000: d = g * 0.7
        elif g <= 15000000: d = 3500000 + (g - 5000000) * 0.4
        elif g <= 45000000: d = 7500000 + (g - 15000000) * 0.15
        elif g <= 100000000: d = 12000000 + (g - 45000000) * 0.05
        else: d = 14750000 + (g - 100000000) * 0.02
        return min(d, 20000000)

    def income_tax(base):
        if base <= 14000000: return base * 0.06
        if base <= 50000000: return 840000 + (base - 14000000) * 0.15
        if base <= 88000000: return 6240000 + (base - 50000000) * 0.24
        if base <= 150000000: return 15360000 + (base - 88000000) * 0.35
        if base <= 300000000: return 37060000 + (base - 150000000) * 0.38
        if base <= 500000000: return 94060000 + (base - 300000000) * 0.4
        if base <= 1000000000: return 174060000 + (base - 500000000) * 0.42
        return 384060000 + (base - 1000000000) * 0.45

    def credit(tax, gross):
        c = tax * 0.55 if tax <= 1300000 else 715000 + (tax - 1300000) * 0.3
        if gross <= 33000000: cap = 740000
        elif gross <= 70000000: cap = max(660000, 740000 - (gross - 33000000) * 0.008)
        elif gross <= 120000000: cap = max(500000, 660000 - (gross - 70000000) * 0.005)
        else: cap = max(200000, 500000 - (gross - 120000000) * 0.005)
        return min(c, cap)

    gft = annual_gross - meal_w * 12
    tax_base = max(0.0, gft - labor_ded(gft) - 1500000 * deps - pension * 12 - (health + ltc) * 12)
    calc_tax = income_tax(tax_base)
    decided = max(0.0, calc_tax - credit(calc_tax, gft) - 130000)
    local = decided * 0.1
    m_tax, m_local = decided / 12, local / 12
    ins = pension + health + ltc + emp
    total = ins + m_tax + m_local
    net = monthly - total
    return dict(annualGross=annual_gross, monthlyGross=monthly, taxableMonthly=taxable,
                pension=pension, health=health, ltc=ltc, emp=emp, insurance=ins,
                monthlyTax=m_tax, monthlyLocal=m_local, totalDeduction=total, net=net,
                netAnnual=net * 12, deductionRatio=total / monthly * 100)


NP_CASES = [
    ("annual_5000_2027", "annual", 5000, 20, 1, 2027),
    ("annual_5000_2026", "annual", 5000, 20, 1, 2026),
    ("monthly_300_2027", "monthly", 300, 20, 1, 2027),
    ("annual_2500_2027", "annual", 2500, 20, 1, 2027),
    ("annual_10000_2027", "annual", 10000, 20, 1, 2027),
    ("annual_20000_cap_2027", "annual", 20000, 0, 1, 2027),
    ("annual_3600_deps4_2026", "annual", 3600, 15, 4, 2026),
    ("zero_meal", "monthly", 250, 0, 1, 2027),
    ("meal_over_salary", "monthly", 100, 40, 1, 2027),
]
for label, mode, amount, meal, deps, year in NP_CASES:
    got = js_call(f"window.WishCalc.netPay({{mode:'{mode}',amount:{amount},meal:{meal},deps:{deps},year:{year}}})")
    ref = ref_net_pay(mode, amount, meal, deps, year)
    for k, v in ref.items():
        check(f"netPay[{label}].{k}", approx(got[k], v, 1e-4), f"got={got[k]} ref={v}")

r27 = js_call("window.WishCalc.netPay({mode:'annual',amount:5000,meal:20,deps:1,year:2027})")
r26 = js_call("window.WishCalc.netPay({mode:'annual',amount:5000,meal:20,deps:1,year:2026})")
check("2027 국민연금 근로자 5.0%", r27["pension"] == 198333 and r27["pensionRate"] == 0.05, str(r27["pension"]))
check("2027 장기요양 건보료의 13.90%", r27["ltc"] == 19820, str(r27["ltc"]))
check("2026 국민연금 4.75%", r26["pension"] == 188416)
check("2027 실수령액 5,000만원 3,550,577원", round(r27["net"]) == 3550577, str(r27["net"]))
check("2026 실수령액 5,000만원 3,559,768원", round(r26["net"]) == 3559768, str(r26["net"]))
check("2027년 감소액 월 9,191원", round(r26["net"]) - round(r27["net"]) == 9191, str(round(r26["net"]) - round(r27["net"])))
r = js_call("window.WishCalc.netPay({mode:'annual',amount:20000,meal:0,deps:1,year:2027})")
check("2027 국민연금 상한 659만원 → 월 최대 329,500원", r["pension"] == 329500, str(r["pension"]))
check("2026 국민연금 상한 → 월 최대 313,025원", js_call("window.WishCalc.netPay({mode:'annual',amount:20000,meal:0,deps:1,year:2026})")["pension"] == 313025)
r_m = js_call("window.WishCalc.netPay({mode:'monthly',amount:300,meal:20,deps:1,year:2027})")
r_a = js_call("window.WishCalc.netPay({mode:'annual',amount:3600,meal:20,deps:1,year:2027})")
check("월급 300만원 = 연봉 3,600만원", approx(r_m["net"], r_a["net"], 1e-6))

# 2026 netPay가 기존 salary.html 정적 표와 일치하는지 (회귀 확인)
salary_html = open(os.path.join(ROOT, "salary.html"), encoding="utf-8").read()
m = re.search(r'<caption>비과세 식대 월 20만원 · 부양가족 1명\(본인\) 기준</caption>.*?<tbody>(.*?)</tbody>', salary_html, re.S)
rows = re.findall(r'<tr><td>([\d,]+)만원</td><td class="num">([\d,]+)원</td><td class="num">([\d,]+)원</td><td class="num">([\d,]+)원</td><td class="num">([\d.]+)%</td></tr>', m.group(1))
check("기존 salary.html 표 9행 파싱", len(rows) == 9)
for sal, net, ins, tax, ratio in rows:
    a = int(sal.replace(",", ""))
    rr = js_call(f"window.WishCalc.netPay({{mode:'annual',amount:{a},meal:20,deps:1,year:2026}})")
    check(f"netPay 2026 회귀 {sal}만원 net", f"{round(rr['net']):,}" == net, f"{round(rr['net']):,} vs {net}")
    check(f"netPay 2026 회귀 {sal}만원 보험", f"{round(rr['insurance']):,}" == ins)
    check(f"netPay 2026 회귀 {sal}만원 공제율", f"{rr['deductionRatio']:.1f}" == ratio)
    check(f"netPay 2026 회귀 {sal}만원 소득세", f"{round(rr['monthlyTax']):,}" == tax)

# ---------------------------------------------------------------
# 2) DOM 배선 테스트 (가짜 document로 app.js boot 실행)
# ---------------------------------------------------------------
DOM_HARNESS = r"""
var results = [];
function runScenario(opts) {
  var store = {};
  function get(id) {
    if (!store[id]) store[id] = { id: id, value: '', textContent: '', innerHTML: '', className: '', style: {},
      addEventListener: function(){}, dispatchEvent: function(){},
      querySelector: function(){ return null; }, parentNode: { className: '' } };
    return store[id];
  }
  Object.keys(opts.fields || {}).forEach(function(k){ get(k).value = String(opts.fields[k]); });
  if (opts.radios) {
    Object.keys(opts.radios).forEach(function(fid){
      var r = opts.radios[fid];
      get(fid).querySelector = function(sel){
        for (var key in r) { if (sel.indexOf(key) >= 0) return { value: r[key] }; }
        return null;
      };
    });
  }
  globalThis.document = { readyState: 'complete', getElementById: get,
    querySelectorAll: function(){ return []; },
    createEvent: function(){ return { initEvent: function(){} }; },
    addEventListener: function(){} };
  globalThis.Intl = { NumberFormat: function(){ this.format = function(n){
    var t = String(Math.round(n)); var neg = t.charAt(0) === '-'; if (neg) t = t.slice(1);
    t = t.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (neg ? '-' : '') + t; }; } };
  eval(opts.app);
  var out = {};
  (opts.outIds || []).forEach(function(id){ out[id] = store[id] ? (store[id].textContent || store[id].innerHTML || '') : '(missing)'; });
  results.push({ name: opts.name, out: out, classes: opts.classIds ? opts.classIds.reduce(function(a,id){ a[id] = store[id] ? store[id].className : ''; return a; }, {}) : {} });
}
__SCENARIOS__
JSON.stringify(results);
"""

c = quickjs.Context()
scen = []
scen.append(dict(
    name="ye_default", app=APP_JS,
    fields={"ye-gross": 5000, "ye-rent-self": 600, "ye-rent-spouse": 0, "ye-spouse-gross": 5000,
            "ye-academy": 120, "ye-school-edu": 100, "ye-children": 2, "ye-parental-monthly": 200,
            "ye-parental-months": 6, "ye-hometown": 20},
    outIds=["res-ye-total", "res-ye-rent", "res-ye-academy", "res-ye-child", "res-ye-home",
            "res-ye-parental-limit", "res-ye-parental-excess", "res-ye-rent-badge", "res-ye-gross"],
    classIds=["res-ye-rent-badge"]))
scen.append(dict(
    name="ye_couple", app=APP_JS,
    fields={"ye-gross": 5000, "ye-rent-self": 600, "ye-rent-spouse": 600, "ye-spouse-gross": 5000,
            "ye-academy": 200, "ye-school-edu": 100, "ye-children": 3, "ye-parental-monthly": 250,
            "ye-parental-months": 12, "ye-hometown": 20},
    outIds=["res-ye-total", "res-ye-rent", "res-ye-rent-spouse", "res-ye-child", "res-ye-home",
            "res-ye-rent-badge", "res-ye-parental-excess"]))
scen.append(dict(
    name="mi_default", app=APP_JS,
    fields={"mi-size": "4", "mi-income": "300"},
    outIds=["res-mi-pct", "res-mi-base", "res-mi-base-2026", "res-mi-live-badge", "res-mi-med-badge",
            "res-mi-hou-badge", "res-mi-edu-badge", "res-mi-youth-badge", "res-mi-live-pay", "res-mi-note"]))
scen.append(dict(
    name="mi_low", app=APP_JS,
    fields={"mi-size": "1", "mi-income": "90"},
    outIds=["res-mi-pct", "res-mi-base", "res-mi-live-badge", "res-mi-med-badge", "res-mi-youth-badge"]))
scen.append(dict(
    name="np_2027", app=APP_JS,
    fields={"np-amount": 5000, "np-meal": 20, "np-deps": 1},
    radios={"netpay-form": {"np-mode": "annual", "np-year": "2027"}},
    outIds=["res-np-net", "res-np-net-annual", "res-np-pension", "res-np-health", "res-np-ltc", "res-np-emp",
            "res-np-tax", "res-np-local", "res-np-year-badge", "res-np-pension-label", "res-np-ltc-label",
            "res-np-diff", "np-amount-label"],
    classIds=["res-np-year-badge"]))
scen.append(dict(
    name="np_2026", app=APP_JS,
    fields={"np-amount": 5000, "np-meal": 20, "np-deps": 1},
    radios={"netpay-form": {"np-mode": "annual", "np-year": "2026"}},
    outIds=["res-np-net", "res-np-pension", "res-np-ltc", "res-np-year-badge", "res-np-pension-label", "res-np-ltc-label"]))
scen.append(dict(
    name="salary_regression", app=APP_JS,
    fields={"sal-amount": 5000, "sal-meal": 20, "sal-dependents": 1},
    radios={"salary-form": {"sal-mode": "annual"}},
    outIds=["res-net", "res-insurance", "res-tax", "res-pension"]))
dom_src = DOM_HARNESS.replace("__SCENARIOS__", "\n".join("runScenario(" + json.dumps(x, ensure_ascii=False) + ");" for x in scen))
dom_out = json.loads(c.eval(dom_src))
D = {x["name"]: x for x in dom_out}

check("DOM ye_default 합계 1,894,000원", D["ye_default"]["out"]["res-ye-total"] == "1,894,000원", str(D["ye_default"]["out"]))
check("DOM ye_default 월세 1,020,000원", D["ye_default"]["out"]["res-ye-rent"] == "1,020,000원")
check("DOM ye_default 학원비 180,000원", D["ye_default"]["out"]["res-ye-academy"] == "180,000원")
check("DOM ye_default 자녀 550,000원", D["ye_default"]["out"]["res-ye-child"] == "550,000원")
check("DOM ye_default 고향사랑 144,000원", D["ye_default"]["out"]["res-ye-home"] == "144,000원")
check("DOM ye_default 육아휴직 한도 1,350만원", D["ye_default"]["out"]["res-ye-parental-limit"] == "1,350만원", D["ye_default"]["out"]["res-ye-parental-limit"])
check("DOM ye_default 월세 배지", "월세 공제 대상" in D["ye_default"]["out"]["res-ye-rent-badge"] and "ok" in D["ye_default"]["classes"]["res-ye-rent-badge"])
check("DOM ye_couple 합계 3,094,000원", D["ye_couple"]["out"]["res-ye-total"] == "3,094,000원", D["ye_couple"]["out"]["res-ye-total"])
check("DOM ye_couple 주말부부 배지", "주말부부" in D["ye_couple"]["out"]["res-ye-rent-badge"])
check("DOM ye_couple 배우자 몫 680,000원", D["ye_couple"]["out"]["res-ye-rent-spouse"].startswith("680,000원"), D["ye_couple"]["out"]["res-ye-rent-spouse"])
check("DOM mi_default 비율 43.3%", D["mi_default"]["out"]["res-mi-pct"] == "43.3%", D["mi_default"]["out"]["res-mi-pct"])
check("DOM mi_default 기준 6,929,885원", D["mi_default"]["out"]["res-mi-base"] == "6,929,885원")
check("DOM mi_default 생계 초과", D["mi_default"]["out"]["res-mi-live-badge"] == "초과")
check("DOM mi_default 주거 대상", D["mi_default"]["out"]["res-mi-hou-badge"] == "대상")
check("DOM mi_default 청년월세 60% 이내", D["mi_default"]["out"]["res-mi-youth-badge"] == "60% 이내")
check("DOM mi_low 비율 32.9%", D["mi_low"]["out"]["res-mi-pct"] == "32.9%", D["mi_low"]["out"]["res-mi-pct"])
check("DOM mi_low 의료 대상", D["mi_low"]["out"]["res-mi-med-badge"] == "대상")
check("DOM np_2027 실수령액 3,550,577원", D["np_2027"]["out"]["res-np-net"] == "3,550,577원", D["np_2027"]["out"]["res-np-net"])
check("DOM np_2027 국민연금 198,333원", D["np_2027"]["out"]["res-np-pension"] == "198,333원")
check("DOM np_2027 장기요양 19,820원", D["np_2027"]["out"]["res-np-ltc"] == "19,820원")
check("DOM np_2027 라벨", D["np_2027"]["out"]["res-np-pension-label"] == "국민연금 (5.0%)" and D["np_2027"]["out"]["res-np-ltc-label"] == "장기요양 (건보료의 13.90%)")
check("DOM np_2027 연봉 라벨", D["np_2027"]["out"]["np-amount-label"] == "연봉 (세전, 만원)")
check("DOM np_2026 실수령액 3,559,768원", D["np_2026"]["out"]["res-np-net"] == "3,559,768원", D["np_2026"]["out"]["res-np-net"])
check("DOM np_2026 라벨", D["np_2026"]["out"]["res-np-pension-label"] == "국민연금 (4.75%)" and D["np_2026"]["out"]["res-np-ltc-label"] == "장기요양 (건보료의 13.14%)")
check("DOM salary 회귀 3,559,768원", D["salary_regression"]["out"]["res-net"] == "3,559,768원", D["salary_regression"]["out"]["res-net"])

# ---------------------------------------------------------------
# 3) 정적 HTML / 링크 검사
# ---------------------------------------------------------------
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.errors = []
        self.ids = []
        self.dup_ids = []
        self.links = []
        self.srcs = []
        self.link_hrefs = []
        self.h1 = 0
        self.ins = []
        self.scripts = []
        self.metas = {}
        self.canonical = None
        self.title = ""
        self.in_title = False
        self.ldjson = []
        self.in_ld = False
        self.details = 0
        self.forms = []
        self.share = False
        self.ad_slot_scripts = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            if a["id"] in self.ids:
                self.dup_ids.append(a["id"])
            self.ids.append(a["id"])
        if tag == "h1":
            self.h1 += 1
        if tag == "a" and "href" in a:
            self.links.append(a["href"])
        if "src" in a:
            self.srcs.append(a["src"])
        if tag == "ins" and "adsbygoogle" in a.get("class", ""):
            self.ins.append(a)
        if tag == "script":
            self.scripts.append(a.get("src") or "inline")
            if a.get("type") == "application/ld+json":
                self.in_ld = True
        if tag == "meta":
            k = a.get("name") or a.get("property")
            if k:
                self.metas[k] = a.get("content", "")
        if tag == "link" and a.get("href"):
            self.link_hrefs.append(a.get("href"))
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a.get("href")
        if tag == "title":
            self.in_title = True
        if tag == "details":
            self.details += 1
        if tag == "form" and "id" in a:
            self.forms.append(a["id"])
        if "data-share-bar" in a:
            self.share = True
        if tag not in VOID:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            if a["id"] in self.ids:
                self.dup_ids.append(a["id"])
            self.ids.append(a["id"])
        if tag == "meta":
            k = a.get("name") or a.get("property")
            if k:
                self.metas[k] = a.get("content", "")

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        if tag == "script" and self.in_ld:
            self.in_ld = False
        if tag == "script" and self.ldjson and self.ldjson[-1] == "__open__":
            self.ldjson[-1] = ""
        if tag not in VOID:
            if not self.stack:
                self.errors.append("extra </%s>" % tag)
            elif self.stack[-1] == tag:
                self.stack.pop()
            else:
                self.errors.append("mismatch </%s> top=%s" % (tag, self.stack[-1]))

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        if self.in_ld:
            if not self.ldjson or self.ldjson[-1] != "":
                self.ldjson.append("")
            self.ldjson[-1] += data


ALL_PAGES = ["index.html", "loan.html", "tax.html", "salary.html", "savings.html", "year-end-tax.html",
             "median-income.html", "net-pay.html", "privacy.html", "404.html"]
PARSED = {}
for f in ALL_PAGES:
    p = os.path.join(ROOT, f)
    check(f"{f} exists", os.path.exists(p))
    raw = open(p, encoding="utf-8").read()
    pp = PageParser()
    pp.feed(raw)
    pp.raw = raw
    PARSED[f] = pp
    check(f"{f} 태그 균형", not pp.errors and not pp.stack, str(pp.errors[:3]) + str(pp.stack[:3]))
    check(f"{f} 중복 id 없음", not pp.dup_ids, str(pp.dup_ids[:5]))
    check(f"{f} title/meta description/canonical", bool(pp.title.strip()) and bool(pp.metas.get("description")) and bool(pp.canonical), "")
    if f != "404.html":
        check(f"{f} og:title/og:url/twitter:card", bool(pp.metas.get("og:title")) and bool(pp.metas.get("og:url")) and pp.metas.get("twitter:card") == "summary_large_image")

# 3개 신규 페이지 구조 검사
NEW_PAGES = {
    "year-end-tax.html": dict(title_kw="2027 연말정산", form="ye-form", prefix=("ye-", "res-ye-"), faqs=5),
    "median-income.html": dict(title_kw="2027 기준 중위소득", form="mi-form", prefix=("mi-", "res-mi-"), faqs=5),
    "net-pay.html": dict(title_kw="2027 실수령액", form="netpay-form", prefix=("np-", "res-np-"), faqs=5),
}
for f, spec in NEW_PAGES.items():
    pp = PARSED[f]
    raw = pp.raw
    check(f"{f} canonical", pp.canonical == "https://calc.wishwifi.com/" + f, str(pp.canonical))
    check(f"{f} og:url", pp.metas.get("og:url") == "https://calc.wishwifi.com/" + f)
    check(f"{f} 제목 키워드", spec["title_kw"] in pp.title)
    check(f"{f} h1 1개", pp.h1 == 1, str(pp.h1))
    check(f"{f} 스타일시트", "assets/style.css" in pp.link_hrefs, str(pp.link_hrefs))
    check(f"{f} 스크립트 app.js/share.js", "assets/app.js" in pp.srcs and "assets/share.js" in pp.srcs, str(pp.srcs))
    check(f"{f} 애드센스 스크립트", "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8530756154544319" in pp.srcs)
    check(f"{f} 애드센스 ins 3개 이상", len(pp.ins) >= 3, str(len(pp.ins)))
    check(f"{f} 애드센스 pub/slot", all(a.get("data-ad-client") == "ca-pub-8530756154544319" and a.get("data-ad-slot") == "7372049826" for a in pp.ins))
    check(f"{f} 폼 id", spec["form"] in pp.forms, str(pp.forms))
    check(f"{f} 공유 바", pp.share and 'data-share="native"' in raw and 'data-share="copy"' in raw and 'data-share="x"' in raw)
    check(f"{f} FAQ details 수", pp.details == spec["faqs"], str(pp.details))
    # JSON-LD
    lds = []
    for blk in pp.ldjson:
        try:
            lds.append(json.loads(blk))
        except Exception as e:
            check(f"{f} JSON-LD 파싱", False, str(e))
    types = [x.get("@type") for x in lds]
    check(f"{f} WebApplication+FAQPage JSON-LD", "WebApplication" in types and "FAQPage" in types, str(types))
    faq_ld_count = sum(len(x.get("mainEntity", [])) for x in lds if x.get("@type") == "FAQPage")
    check(f"{f} FAQ JSON-LD 수 = details 수", faq_ld_count == pp.details, f"{faq_ld_count} vs {pp.details}")
    # JS가 참조하는 id가 HTML에 모두 존재
    pat = re.compile(r"'((?:" + "|".join(spec["prefix"]) + r")[a-z0-9-]+)'")
    js_ids = set(pat.findall(APP_JS))
    missing = sorted(i for i in js_ids if i not in pp.ids and not any(x.startswith(i + "-") for x in pp.ids))
    check(f"{f} JS 참조 id ↔ HTML", not missing, str(missing))
    # 외부 스크립트는 애드센스만
    ext_scripts = [s for s in pp.scripts if s != "inline" and not s.startswith("assets/") and "pagead2.googlesyndication.com" not in s]
    check(f"{f} 외부 스크립트 없음", not ext_scripts, str(ext_scripts))
    check(f"{f} 내부 네트워크/AI 호출 없음", not re.search(r"fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|openai|anthropic|gemini", raw))

# 콘텐츠 요구사항 키워드
ye = PARSED["year-end-tax.html"].raw
for kw in ["주말부부", "월세", "각자", "예체능", "15%", "25만", "30만", "40만", "육아휴직", "고향사랑", "부부 합산", "1,000만원", "300만원", "144,000"]:
    check(f"year-end-tax 내용: {kw}", kw in ye)
check("year-end-tax 다자녀 금액", "250,000원" in ye and "550,000원" in ye and "950,000원" in ye)
mi = PARSED["median-income.html"].raw
for kw in ["2027", "기준 중위소득", "6,929,885원", "6.7", "32%", "40%", "48%", "50%", "60%", "생계급여", "의료급여", "주거급여", "교육급여", "청년월세", "2,736,042원"]:
    check(f"median-income 내용: {kw}", kw in mi)
np_raw = PARSED["net-pay.html"].raw
for kw in ["2027", "국민연금", "10%", "9.5%", "4.75%", "5.0%", "건강보험", "3.595%", "장기요양", "13.90%", "13.14%", "고용보험", "0.9%", "비과세 식대", "부양가족", "소득세", "지방소득세", "3,550,577원", "9,191원"]:
    check(f"net-pay 내용: {kw}", kw in np_raw)

# 모든 페이지 내비 7링크 + 푸터 7계산기
for f in ALL_PAGES:
    raw = PARSED[f].raw
    nav_m = re.search(r'<nav class="site-nav" aria-label="계산기 목록">(.*?)</nav>', raw, re.S)
    check(f"{f} site-nav 존재", bool(nav_m))
    if nav_m:
        for href in ["loan.html", "tax.html", "salary.html", "savings.html", "year-end-tax.html", "median-income.html", "net-pay.html"]:
            check(f"{f} nav 링크 {href}", f'href="{href}"' in nav_m.group(1))
    check(f"{f} 푸터에 3종 링크", all(f'href="{h}"' in raw for h in ["year-end-tax.html", "median-income.html", "net-pay.html"]))

# 내부 링크/앵커/리소스 검증
for f, pp in PARSED.items():
    for href in pp.links:
        if href.startswith(("http://", "https://", "mailto:", "data:")):
            continue
        target, _, frag = href.partition("#")
        if not target:
            check(f"{f} 앵커 #{frag} 존재", frag in pp.ids, href)
            continue
        fp = os.path.join(ROOT, target)
        check(f"{f} 링크 {href} 파일 존재", os.path.exists(fp), href)
        if frag and os.path.exists(fp):
            t_ids = PARSED[target].ids if target in PARSED else []
            check(f"{f} 링크 앵커 {href}", frag in t_ids, href)
    for src in pp.srcs:
        if src.startswith(("http://", "https://", "data:")):
            continue
        check(f"{f} 리소스 {src} 존재", os.path.exists(os.path.join(ROOT, src)), src)

# index.html 카드·문구
idx = PARSED["index.html"].raw
for href in ["year-end-tax.html", "median-income.html", "net-pay.html"]:
    check(f"index 카드 {href}", f'class="card calc-link" href="{href}"' in idx)
check("index 7개 계산기 문구", "계산기 7개" in idx and "7개" in idx and "7종" in idx)
check("index 계산기 목록 7장", idx.count('class="card calc-link"') == 7, str(idx.count('class="card calc-link"')))

# sitemap / llms / assets
sm = open(os.path.join(ROOT, "sitemap.xml"), encoding="utf-8").read()
try:
    root_el = ET.fromstring(sm)
    locs = [e.text for e in root_el.iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
    lastmods = [e.text for e in root_el.iter("{http://www.sitemaps.org/schemas/sitemap/0.9}lastmod")]
    check("sitemap 파싱", True)
    for slug in ["year-end-tax.html", "median-income.html", "net-pay.html"]:
        check(f"sitemap {slug}", "https://calc.wishwifi.com/" + slug in locs)
    check("sitemap lastmod 2026-12-17", all(x == "2026-12-17" for x in lastmods), str(set(lastmods)))
except Exception as e:
    check("sitemap 파싱", False, str(e))
llms = open(os.path.join(ROOT, "llms.txt"), encoding="utf-8").read()
for slug in ["year-end-tax.html", "median-income.html", "net-pay.html"]:
    check(f"llms.txt {slug}", slug in llms)
check("llms.txt 7종", "7종" in llms and "2027" in llms)
for asset in ["assets/style.css", "assets/app.js", "assets/share.js", "assets/og-image.png", "ads.txt", "robots.txt", "_headers"]:
    check(f"asset {asset}", os.path.exists(os.path.join(ROOT, asset)))

# app.js 내 네트워크 호출 없음
check("app.js 네트워크/AI 호출 없음", not re.search(r"fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|openai|anthropic|gemini", APP_JS))

print(f"\n결과: {PASS} 통과 / {FAIL} 실패 (총 {PASS + FAIL})")
if FAIL:
    print("실패 목록:")
    for x in FAILS:
        print(" -", x)
    sys.exit(1)
print("100% 통과")
