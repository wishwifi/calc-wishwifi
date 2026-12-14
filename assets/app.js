/* calc.wishwifi.com — 계산 로직
   2026년 기준 요율 반영 (국민연금 9.5% / 건강보험 7.19% / 장기요양 0.9448% / 고용보험 1.8%)
   모든 결과는 참고용 추정치입니다. */
(function () {
  'use strict';

  var WON = 10000; // 1만원
  var nf = new Intl.NumberFormat('ko-KR');

  function $(id) { return document.getElementById(id); }
  function num(el, fallback) {
    if (!el) return fallback || 0;
    var raw = String(el.value).replace(/[,\s]/g, '');
    var v = parseFloat(raw);
    return isFinite(v) ? v : (fallback || 0);
  }
  function money(n) { return nf.format(Math.round(n)) + '원'; }
  function man(n) { return nf.format(Math.round(n)) + '만원'; }
  function pct(n, d) { return (n).toFixed(d === undefined ? 1 : d) + '%'; }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
  function setClass(el, cls) { if (el) el.className = cls; }
  function setWidth(id, ratio) {
    var el = $(id);
    if (el) el.style.width = Math.max(0, Math.min(100, ratio)) + '%';
  }
  var clamp = function (v, a, b) { return Math.min(Math.max(v, a), b); };

  /* ============================================================
     1) 주담대 · DSR · 대출이자
     ============================================================ */

  function loanPlan(P, ratePct, months, method) {
    if (months < 1) months = 1;
    var i = ratePct / 100 / 12;
    var first, last, total, interest;

    if (method === 'epi') {                      // 원리금균등
      var m = i === 0 ? P / months : P * i / (1 - Math.pow(1 + i, -months));
      first = m; last = m; total = m * months; interest = total - P;
    } else if (method === 'ep') {                // 원금균등
      var pr = P / months;
      first = pr + P * i;
      last = pr + pr * i;
      interest = P * i * (months + 1) / 2;
      total = P + interest;
    } else {                                     // 만기일시
      first = P * i; last = P * i;
      interest = P * i * months;
      total = P + interest;
    }

    var k = Math.min(12, months);
    var annual;
    if (method === 'epi') {
      annual = first * k;
    } else if (method === 'ep') {
      annual = k * (P / months) + i * (k * P - (P / months) * (k * (k - 1) / 2));
    } else {
      annual = i * P * k + (months <= 12 ? P : 0);
    }

    return { first: first, last: last, avg: total / months, total: total, interest: interest, annual: annual, months: months };
  }

  var LOAN_LABEL = { epi: '원리금균등', ep: '원금균등', bullet: '만기일시' };

  function initLoan() {
    var form = $('loan-form');
    if (!form) return;

    function calc() {
      var P = num($('loan-amount')) * WON;
      var rate = num($('loan-rate'));
      var years = num($('loan-years'));
      var months = Math.round(years * 12);
      var methodEl = form.querySelector('input[name="loan-method"]:checked');
      var method = methodEl ? methodEl.value : 'epi';
      var income = num($('loan-income')) * WON;
      var existing = num($('loan-existing')) * WON;
      var spread = num($('loan-spread'), 1.5);
      var capEl = $('loan-dsr-cap');
      var cap = capEl ? parseFloat(capEl.value) : 40;

      if (P <= 0 || months < 1) {
        setText('res-monthly', '0원');
        return;
      }

      var plan = loanPlan(P, rate, months, method);
      var effYears = months / 12;

      setText('res-monthly', money(plan.first));
      setText('res-monthly-label', method === 'ep' ? '월 상환액 (첫 달, 최대)' : (method === 'bullet' ? '월 이자 (만기 원금 별도)' : '월 상환액 (매월 동일)'));
      setText('res-last', money(plan.last));
      setText('res-interest', money(plan.interest));
      setText('res-total', money(plan.total));
      setText('res-annual', money(plan.annual));
      setText('res-term', years + '년 (' + months + '회차) · ' + LOAN_LABEL[method]);

      // ---- DSR ----
      if (income > 0) {
        var dsr = (plan.annual + existing) / income * 100;
        var stressed = loanPlan(P, rate + spread, months, method).annual;
        var dsrS = (stressed + existing) / income * 100;

        setText('res-dsr', pct(dsr));
        setWidth('res-dsr-bar', dsr / cap * 100);
        setClass($('res-dsr-bar').parentNode, 'meter' + (dsr > cap ? ' bad' : (dsr > cap * 0.9 ? ' warn' : '')));
        badge('res-dsr-badge', dsr, cap);

        setText('res-dsr-stress', pct(dsrS));
        setWidth('res-dsr-stress-bar', dsrS / cap * 100);
        setClass($('res-dsr-stress-bar').parentNode, 'meter' + (dsrS > cap ? ' bad' : (dsrS > cap * 0.9 ? ' warn' : '')));
        badge('res-dsr-stress-badge', dsrS, cap);
        setText('res-dsr-spread', spread + '%p');

        // 스트레스 DSR 기준 최대 대출 가능액 (원리금이 대출금액에 비례하므로 1원당 상환액으로 역산)
        var perWon = loanPlan(1, rate + spread, months, method).annual;
        var allowed = cap / 100 * income - existing;
        var maxLoan = perWon > 0 ? Math.max(0, allowed / perWon) : 0;
        setText('res-limit', money(maxLoan));

        var room = maxLoan - P;
        var roomEl = $('res-room');
        if (roomEl) {
          roomEl.textContent = room >= 0 ? ('여유 ' + money(room)) : ('초과 ' + money(-room));
          roomEl.className = room >= 0 ? 'pos' : 'neg';
        }
        var note = $('res-room-note');
        if (note) {
          if (room >= 0) {
            note.className = 'note ok';
            note.innerHTML = '<b>' + pct(cap, 0) + ' 기준으로 약 ' + money(room) + '의 여유</b>가 있습니다. 실제 한도는 금융기관의 총부채·신용평가·담보가치(LTV) 심사에 따라 달라집니다.';
          } else {
            note.className = 'note warn';
            note.innerHTML = '<b>' + pct(cap, 0) + ' 기준 한도를 약 ' + money(-room) + ' 초과</b>합니다. 대출금액을 줄이거나 기간을 늘리면 DSR이 낮아집니다.';
          }
        }
      } else {
        setText('res-dsr', '—');
        setText('res-dsr-stress', '—');
        setText('res-limit', '—');
        setWidth('res-dsr-bar', 0); setWidth('res-dsr-stress-bar', 0);
        setText('res-room', '—');
        var n2 = $('res-room-note');
        if (n2) { n2.className = 'note'; n2.textContent = '연소득을 입력하면 DSR과 대출 한도를 함께 계산합니다.'; }
      }

      // ---- 상환방식 비교 ----
      var body = $('loan-compare-body');
      if (body) {
        var rows = ['epi', 'ep', 'bullet'].map(function (m) {
          var p = loanPlan(P, rate, months, m);
          return '<tr' + (m === method ? ' style="background:#f2f7ff"' : '') + '><td><b>' + LOAN_LABEL[m] + '</b></td>' +
            '<td class="num">' + money(p.first) + '</td>' +
            '<td class="num">' + money(p.interest) + '</td>' +
            '<td class="num">' + money(p.total) + '</td></tr>';
        }).join('');
        body.innerHTML = rows;
      }
    }

    function badge(id, value, cap) {
      var el = $(id);
      if (!el) return;
      if (value > cap) { el.className = 'badge bad'; el.textContent = '한도 초과'; }
      else if (value > cap * 0.9) { el.className = 'badge warn'; el.textContent = '한도 근접'; }
      else { el.className = 'badge ok'; el.textContent = '한도 이내'; }
    }

    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
    calc();
  }

  /* ============================================================
     2) 연말정산 · 연금저축 / IRP 세액공제
     ============================================================ */

  function initTax() {
    var form = $('tax-form');
    if (!form) return;

    var PENSION_LIMIT = 600, TOTAL_LIMIT = 900;

    function calc() {
      var gross = num($('tax-salary'));            // 총급여 (만원)
      var pension = Math.max(0, num($('tax-pension')));
      var irp = Math.max(0, num($('tax-irp')));

      var rate = gross <= 5500 ? 16.5 : 13.2;
      var pensionApplied = Math.min(pension, PENSION_LIMIT);
      var irpApplied = Math.min(irp, Math.max(0, TOTAL_LIMIT - pensionApplied));
      var applied = pensionApplied + irpApplied;
      var refund = applied * WON * rate / 100;
      var excess = Math.max(0, pension + irp - applied);
      var remain = Math.max(0, TOTAL_LIMIT - applied);
      var refundIfFull = remain * WON * rate / 100;

      setText('res-refund', money(refund));
      setText('res-rate', pct(rate));
      setText('res-applied', man(applied));
      setText('res-excess', excess > 0 ? man(excess) : '0만원');
      setText('res-remain', man(remain));
      setText('res-more', remain > 0 ? money(refundIfFull) : '0원');
      setText('res-max', money(TOTAL_LIMIT * WON * rate / 100));
      setText('res-salary-band', gross <= 5500 ? '총급여 5,500만원 이하 (16.5%)' : '총급여 5,500만원 초과 (13.2%)');
      setText('res-pension-applied', man(pensionApplied));
      setText('res-irp-applied', man(irpApplied));

      var note = $('res-tax-note');
      if (note) {
        var msg = '';
        if (excess > 0) {
          msg += '<b>' + man(excess) + '은 공제 한도를 넘어 이번 연도에 공제되지 않습니다.</b> 연금저축은 연 600만원, 연금저축+IRP 합산은 연 900만원까지 공제되며, 한도를 넘긴 납입액은 다음 연도로 이월해 공제받을 수 있습니다(연금 수령 전).';
        } else if (remain > 0) {
          msg += '<b>' + man(remain) + '을 더 납입하면 세금 ' + money(refundIfFull) + '을 추가로 돌려받을 수 있습니다.</b> 공제 한도는 연금저축 600만원, IRP를 합쳐 900만원입니다.';
        } else {
          msg += '<b>올해 공제 한도(900만원)를 모두 채웠습니다.</b> 총급여 5,500만원 이하면 최대 148만 5천원, 초과면 최대 118만 8천원까지 돌려받습니다.';
        }
        note.className = excess > 0 ? 'note warn' : 'note ok';
        note.innerHTML = msg;
      }
    }

    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
    calc();
  }

  /* ============================================================
     3) 연봉 · 월급 실수령액
     ============================================================ */

  var RATE = {
    pension: 0.0475,        // 국민연금 근로자 4.75% (총 9.5%)
    health: 0.03595,        // 건강보험 근로자 3.595% (총 7.19%)
    ltc: 0.9448 / 7.19,     // 장기요양 = 건강보험료 × 0.9448/7.19 (13.14%)
    emp: 0.009              // 고용보험 근로자 0.9% (실업급여)
  };
  var PENSION_BASE_MIN = 410000;
  var PENSION_BASE_MAX = 6590000;

  function laborDeduction(gross) {
    var d;
    if (gross <= 5000000) d = gross * 0.7;
    else if (gross <= 15000000) d = 3500000 + (gross - 5000000) * 0.4;
    else if (gross <= 45000000) d = 7500000 + (gross - 15000000) * 0.15;
    else if (gross <= 100000000) d = 12000000 + (gross - 45000000) * 0.05;
    else d = 14750000 + (gross - 100000000) * 0.02;
    return Math.min(d, 20000000);
  }

  function incomeTax(base) {
    if (base <= 14000000) return base * 0.06;
    if (base <= 50000000) return 840000 + (base - 14000000) * 0.15;
    if (base <= 88000000) return 6240000 + (base - 50000000) * 0.24;
    if (base <= 150000000) return 15360000 + (base - 88000000) * 0.35;
    if (base <= 300000000) return 37060000 + (base - 150000000) * 0.38;
    if (base <= 500000000) return 94060000 + (base - 300000000) * 0.4;
    if (base <= 1000000000) return 174060000 + (base - 500000000) * 0.42;
    return 384060000 + (base - 1000000000) * 0.45;
  }

  function earnedIncomeCredit(tax, gross) {
    var credit = tax <= 1300000 ? tax * 0.55 : 715000 + (tax - 1300000) * 0.3;
    var cap;
    if (gross <= 33000000) cap = 740000;
    else if (gross <= 70000000) cap = Math.max(660000, 740000 - (gross - 33000000) * 0.008);
    else if (gross <= 120000000) cap = Math.max(500000, 660000 - (gross - 70000000) * 0.005);
    else cap = Math.max(200000, 500000 - (gross - 120000000) * 0.005);
    return Math.min(credit, cap);
  }

  function initSalary() {
    var form = $('salary-form');
    if (!form) return;

    function calc() {
      var modeEl = form.querySelector('input[name="sal-mode"]:checked');
      var mode = modeEl ? modeEl.value : 'annual';
      var amount = num($('sal-amount'));
      var mealIn = Math.max(0, num($('sal-meal')));
      var deps = Math.max(1, Math.round(num($('sal-dependents'), 1)));

      var annualGross = mode === 'annual' ? amount * WON : amount * WON * 12;
      if (annualGross <= 0) return;

      var monthlyGross = annualGross / 12;
      var meal = Math.min(mealIn * WON, monthlyGross);
      var taxableMonthly = Math.max(0, monthlyGross - meal);

      var pensionBase = clamp(taxableMonthly, PENSION_BASE_MIN, PENSION_BASE_MAX);
      var pension = Math.floor(pensionBase * RATE.pension);
      var health = Math.floor(taxableMonthly * RATE.health / 10) * 10;
      var ltc = Math.floor(health * RATE.ltc / 10) * 10;
      var emp = Math.floor(taxableMonthly * RATE.emp / 10) * 10;

      // 소득세 (연말정산 기준 추정)
      var grossForTax = annualGross - meal * 12;
      var labor = laborDeduction(grossForTax);
      var personal = 1500000 * deps;
      var pensionYear = pension * 12;
      var healthYear = (health + ltc) * 12;
      var taxBase = Math.max(0, grossForTax - labor - personal - pensionYear - healthYear);
      var calcTax = incomeTax(taxBase);
      var credit = earnedIncomeCredit(calcTax, grossForTax);
      var standardCredit = 130000;                       // 표준세액공제
      var decided = Math.max(0, calcTax - credit - standardCredit);
      var local = decided * 0.1;

      var monthlyTax = decided / 12;
      var monthlyLocal = local / 12;
      var totalDeduction = pension + health + ltc + emp + monthlyTax + monthlyLocal;
      var net = monthlyGross - totalDeduction;

      setText('res-net', money(net));
      setText('res-net-annual', money(net * 12));
      setText('res-gross-monthly', money(monthlyGross));
      setText('res-gross-annual', money(annualGross));
      setText('res-deduction', money(totalDeduction));
      setText('res-deduction-ratio', pct(totalDeduction / monthlyGross * 100));
      setText('res-pension', money(pension));
      setText('res-health', money(health));
      setText('res-ltc', money(ltc));
      setText('res-emp', money(emp));
      setText('res-tax', money(monthlyTax));
      setText('res-local', money(monthlyLocal));
      setText('res-insurance', money(pension + health + ltc + emp));
      setText('res-taxable', money(taxableMonthly));
      setText('res-meal', money(meal));
      setText('res-deps', deps + '명');
      setText('sal-amount-label', mode === 'annual' ? '연봉 (세전, 만원)' : '월급 (세전, 만원)');

      // 연봉 구간에 따른 안내
      var note = $('res-salary-note');
      if (note) {
        note.className = 'note';
        note.innerHTML = '4대보험은 <b>2026년 요율</b>(국민연금 4.75%, 건강보험 3.595%, 장기요양 건보료의 13.14%, 고용보험 0.9%)로 계산했습니다. 소득세는 근로소득공제·기본공제(부양가족 ' + deps + '명)·연금보험료공제·건강보험료 특별소득공제·표준세액공제를 반영한 <b>추정치</b>이며, 실제 공제액은 회사의 간이세액표·부양가족 구성·연말정산 결과에 따라 달라집니다.';
      }
    }

    // 연봉/월급 전환 시 금액 스케일 유지 (같은 숫자를 그대로 두면 오해가 커서 안내만 표시)
    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
    calc();
  }

  /* ============================================================
     4) 적립식 복리 · 퇴직금
     ============================================================ */

  function initSavings() {
    var form = $('savings-form');
    if (form) {
      function calc() {
        var monthly = Math.max(0, num($('sav-monthly'))) * WON;
        var rate = num($('sav-rate'));
        var years = Math.max(0, num($('sav-years')));
        var months = Math.round(years * 12);
        var i = rate / 100 / 12;

        var fv = months === 0 ? 0 : (i === 0 ? monthly * months : monthly * ((Math.pow(1 + i, months) - 1) / i));
        var paid = monthly * months;
        var gain = fv - paid;

        setText('res-fv', money(fv));
        setText('res-paid', money(paid));
        setText('res-gain', money(gain));
        setText('res-gain-ratio', paid > 0 ? pct(gain / paid * 100) : '0%');
        setText('res-multiple', paid > 0 ? (fv / paid).toFixed(2) + '배' : '—');
        setText('res-months', months + '개월');

        var body = $('sav-table-body');
        if (body && years > 0) {
          var rows = '';
          var marks = [];
          for (var y = 5; y <= years; y += 5) marks.push(y);
          if (marks.indexOf(years) === -1) marks.push(years);
          marks.forEach(function (y) {
            var n = y * 12;
            var v = i === 0 ? monthly * n : monthly * ((Math.pow(1 + i, n) - 1) / i);
            var p = monthly * n;
            rows += '<tr><td class="num">' + y + '년</td><td class="num">' + money(p) + '</td><td class="num">' + money(v) + '</td><td class="num">' + money(v - p) + '</td></tr>';
          });
          body.innerHTML = rows;
        }
      }
      form.addEventListener('input', calc);
      form.addEventListener('change', calc);
      form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
      calc();
    }

    var sevForm = $('severance-form');
    if (sevForm) {
      function calcSev() {
        var salary = Math.max(0, num($('sev-salary'))) * WON;  // 월평균급여
        var years = Math.max(0, num($('sev-years')));
        var extraMonths = Math.max(0, num($('sev-months')));
        var totalYears = years + extraMonths / 12;
        var daily = salary / 30;
        var sev = salary * totalYears;                          // 1일 평균임금 × 30 × (근속일수/365)

        setText('res-sev', money(sev));
        setText('res-sev-years', totalYears.toFixed(1) + '년');
        setText('res-sev-daily', money(daily));
        setText('res-sev-30', money(daily * 30));
        setText('res-sev-dc', money(salary));                   // DC형 연간 적립액(임금총액의 1/12 = 월평균급여)
        var note = $('res-sev-note');
        if (note) {
          note.className = 'note';
          note.innerHTML = '퇴직금 = 1일 평균임금 × 30일 × (총 근속일수 ÷ 365)로 계산했습니다. 월평균급여를 1일 평균임금의 30배로 가정했으므로, 실제로는 <b>최종 3개월 임금총액(상여·연차수당 포함)과 연차수당</b>이 반영되어 이보다 많아질 수 있습니다. 퇴직소득세는 별도로 원천징수됩니다.';
        }
      }
      sevForm.addEventListener('input', calcSev);
      sevForm.addEventListener('change', calcSev);
      sevForm.addEventListener('submit', function (e) { e.preventDefault(); calcSev(); });
      calcSev();
    }
  }

  /* ============================================================
     공통: 초기화 버튼
     ============================================================ */
  function initReset() {
    var buttons = document.querySelectorAll('[data-reset]');
    Array.prototype.forEach.call(buttons, function (btn) {
      btn.addEventListener('click', function () {
        var form = $(btn.getAttribute('data-reset'));
        if (!form) return;
        form.reset();
        var ev = document.createEvent('HTMLEvents');
        ev.initEvent('input', true, false);
        form.dispatchEvent(ev);
      });
    });
  }

  function boot() {
    initLoan();
    initTax();
    initSalary();
    initSavings();
    initReset();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
