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
     5) 2027 연말정산 달라진 공제 (2026년 귀속 · 2027년 1~2월 정산)
     ============================================================ */

  function yearEndTax(inp) {
    inp = inp || {};
    var gross = Math.max(0, inp.gross || 0);                // 총급여 (만원)
    var rentSelf = Math.max(0, inp.rentSelf || 0);           // 내 월세 (연, 만원)
    var rentSpouse = Math.max(0, inp.rentSpouse || 0);       // 배우자 월세 (연, 만원)
    var spouseGross = Math.max(0, inp.spouseGross || 0);     // 배우자 총급여 (만원)
    var academy = Math.max(0, inp.academy || 0);             // 예체능 학원비 (연, 만원)
    var schoolEdu = Math.max(0, inp.schoolEdu || 0);         // 학교 교육비 (연, 만원)
    var children = Math.max(0, Math.round(inp.children || 0));
    var parentalMonthly = Math.max(0, inp.parentalMonthly || 0);
    var parentalMonths = Math.max(0, Math.round(inp.parentalMonths || 0));
    var hometown = Math.max(0, inp.hometown || 0);           // 고향사랑기부금 (연, 만원)

    // ── 월세 세액공제: 주말부부 각자 공제, 부부 합산 연 1,000만원 한도
    var RENT_CAP = 1000;
    var rentRateSelf = gross <= 5500 ? 0.17 : (gross <= 8000 ? 0.15 : 0);
    var rentRateSpouse = spouseGross <= 5500 ? 0.17 : (spouseGross <= 8000 ? 0.15 : 0);
    var ownRent = Math.min(rentSelf, RENT_CAP);
    var couple = rentSpouse > 0;
    var spouseRent = 0;
    if (couple) {
      var excessRent = Math.max(0, ownRent + rentSpouse - RENT_CAP);   // 초과분은 배우자 몫에서 차감
      spouseRent = Math.max(0, rentSpouse - excessRent);
    }
    var ownRentApplied = (gross > 0 && gross <= 8000) ? ownRent : 0;
    var spouseRentApplied = (couple && spouseGross > 0 && spouseGross <= 8000) ? spouseRent : 0;
    var rentCreditSelf = ownRentApplied * WON * rentRateSelf;
    var rentCreditSpouse = spouseRentApplied * WON * rentRateSpouse;
    var rentCredit = rentCreditSelf + rentCreditSpouse;

    // ── 교육비 세액공제: 초등 1~2학년(만 9세 미만) 예체능 학원비 15%, 학교 교육비와 합산 1명당 연 300만원
    var EDU_CAP = 300;
    var eduRoom = Math.max(0, EDU_CAP - schoolEdu);
    var academyApplied = Math.min(academy, eduRoom);
    var academyCredit = academyApplied * WON * 0.15;
    var eduTotal = Math.min(EDU_CAP, schoolEdu + academy);

    // ── 자녀 세액공제: 첫째 25만 · 둘째 30만 · 셋째부터 1명당 40만
    var childCredit;
    if (children <= 0) childCredit = 0;
    else if (children === 1) childCredit = 250000;
    else childCredit = 250000 + 300000 + (children - 2) * 400000;

    // ── 육아휴직수당: 고용보험 급여는 전액 비과세, 사립학교 사무직원 등 수당은 기간별 한도(1~3월 250·4~6월 200·7월~ 160)
    var parentalLimit = 0;
    for (var m = 1; m <= parentalMonths; m++) {
      parentalLimit += (m <= 3 ? 250 : (m <= 6 ? 200 : 160));
    }
    var parentalPaid = parentalMonthly * parentalMonths;
    var parentalExcess = Math.max(0, parentalPaid - parentalLimit);

    // ── 고향사랑기부금: 10만 이하 100/110, 10만 초과~20만 40%, 20만 초과 15% (지방소득세 10% 별도)
    var homeApplied = Math.min(hometown, 2000);
    var homeWon = homeApplied * WON;
    var homeIncome;
    if (homeWon <= 100000) homeIncome = homeWon * 100 / 110;
    else if (homeWon <= 200000) homeIncome = 100000 * 100 / 110 + (homeWon - 100000) * 0.40;
    else homeIncome = 100000 * 100 / 110 + 100000 * 0.40 + (homeWon - 200000) * 0.15;
    var homeLocal = homeIncome * 0.10;
    var homeCredit = homeIncome + homeLocal;

    return {
      gross: gross, rentSelf: rentSelf, rentSpouse: rentSpouse, spouseGross: spouseGross,
      academy: academy, schoolEdu: schoolEdu,
      rentRateSelf: rentRateSelf, rentRateSpouse: rentRateSpouse, couple: couple,
      ownRentApplied: ownRentApplied, spouseRentApplied: spouseRentApplied,
      rentCreditSelf: rentCreditSelf, rentCreditSpouse: rentCreditSpouse, rentCredit: rentCredit,
      eduRoom: eduRoom, academyApplied: academyApplied, academyCredit: academyCredit, eduTotal: eduTotal,
      children: children, childCredit: childCredit,
      parentalLimit: parentalLimit, parentalPaid: parentalPaid, parentalExcess: parentalExcess,
      homeApplied: homeApplied, homeIncome: homeIncome, homeLocal: homeLocal, homeCredit: homeCredit,
      totalCredit: rentCredit + academyCredit + childCredit + homeCredit
    };
  }

  function initYearEndTax() {
    var form = $('ye-form');
    if (!form) return;

    function calc() {
      var r = yearEndTax({
        gross: num($('ye-gross')),
        rentSelf: num($('ye-rent-self')),
        rentSpouse: num($('ye-rent-spouse')),
        spouseGross: num($('ye-spouse-gross'), 5000),
        academy: num($('ye-academy')),
        schoolEdu: num($('ye-school-edu')),
        children: num($('ye-children')),
        parentalMonthly: num($('ye-parental-monthly')),
        parentalMonths: num($('ye-parental-months')),
        hometown: num($('ye-hometown'))
      });

      setText('res-ye-total', money(r.totalCredit));
      setText('res-ye-gross', money(r.gross * WON));
      setText('res-ye-sub', '월세 ' + money(r.rentCredit) + ' · 학원비 ' + money(r.academyCredit) + ' · 자녀 ' + money(r.childCredit) + ' · 고향사랑 ' + money(r.homeCredit));

      setText('res-ye-rent', money(r.rentCredit));
      setText('res-ye-rent-self', money(r.rentCreditSelf) + (r.ownRentApplied > 0 ? ' (' + man(r.ownRentApplied) + ' × ' + pct(r.rentRateSelf * 100, 0) + ')' : ' (대상 아님)'));
      setText('res-ye-rent-spouse', r.couple ? (money(r.rentCreditSpouse) + (r.spouseRentApplied > 0 ? ' (' + man(r.spouseRentApplied) + ' × ' + pct(r.rentRateSpouse * 100, 0) + ')' : ' (대상 아님)')) : '—');
      setText('res-ye-rent-rate', r.rentRateSelf > 0 ? pct(r.rentRateSelf * 100, 0) : '—');
      var rb = $('res-ye-rent-badge');
      if (rb) {
        if (r.rentSelf <= 0) { rb.className = 'badge warn'; rb.textContent = '월세 없음'; }
        else if (r.gross <= 0 || r.gross > 8000) { rb.className = 'badge bad'; rb.textContent = '총급여 초과'; }
        else if (r.couple && r.spouseGross > 8000) { rb.className = 'badge warn'; rb.textContent = '배우자 제외'; }
        else if (r.couple) { rb.className = 'badge ok'; rb.textContent = '주말부부 각자 공제'; }
        else { rb.className = 'badge ok'; rb.textContent = '월세 공제 대상'; }
      }

      setText('res-ye-academy', money(r.academyCredit));
      setText('res-ye-academy-applied', man(r.academyApplied));
      setText('res-ye-edu-room', man(r.eduRoom));
      setText('res-ye-edu-total', man(r.eduTotal) + ' / 300만원');

      setText('res-ye-child', money(r.childCredit));
      setText('res-ye-child-detail', r.children + '명');

      setText('res-ye-home', money(r.homeCredit));
      setText('res-ye-home-income', money(r.homeIncome));
      setText('res-ye-home-local', money(r.homeLocal));

      setText('res-ye-parental-limit', man(r.parentalLimit));
      setText('res-ye-parental-paid', man(r.parentalPaid));
      setText('res-ye-parental-excess', r.parentalExcess > 0 ? man(r.parentalExcess) : '0만원');

      var note = $('res-ye-note');
      if (note) {
        var parts = [];
        if (r.couple) parts.push('주말부부로 <b>부부 합산 연 1,000만원</b> 한도를 적용하고, 넘는 금액은 배우자 몫에서 뺐습니다.');
        if (r.gross > 8000) parts.push('<b>총급여 8,000만원 초과</b>라 월세액 세액공제 대상이 아닙니다.');
        if (r.academy > r.academyApplied) parts.push('학원비는 학교 교육비와 합쳐 <b>자녀 1명당 연 300만원</b>까지만 공제됩니다.');
        if (r.parentalExcess > 0) parts.push('기간별 비과세 한도를 넘는 <b>' + man(r.parentalExcess) + '</b>이 과세 대상입니다(고용보험 육아휴직급여는 전액 비과세).');
        if (r.children > 0) parts.push('자녀 세액공제는 2026년 귀속 기준 <b>9세 이상</b>(2016년 이전 출생, 2017년생 제외) 자녀부터 대상입니다.');
        parts.push('세액공제는 결정세액 한도 안에서만 적용되므로 실제 환급액은 달라질 수 있습니다.');
        note.className = r.gross > 8000 ? 'note warn' : 'note';
        note.innerHTML = parts.join(' ');
      }
    }

    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
    calc();
  }

  /* ============================================================
     6) 2027 기준 중위소득 & 복지 자격
     ============================================================ */

  var MEDIAN_2027 = [0, 2736042, 4480645, 5718091, 6929885, 8063019, 9129201, 10152665];
  var MEDIAN_2026 = [0, 2564238, 4199292, 5359036, 6494738, 7556719, 8555952, 9515150];

  function medianBase(year, size) {
    var n = Math.max(1, Math.round(size || 1));
    var arr = year === 2026 ? MEDIAN_2026 : MEDIAN_2027;
    if (n <= 7) return arr[n];
    var step = MEDIAN_2027[7] - MEDIAN_2027[6];   // 8인 이상은 7인 금액에 1명당 차액을 더함
    return MEDIAN_2027[7] + (n - 7) * step;
  }

  function medianIncomeCalc(size, incomeWon) {
    var n = Math.max(1, Math.round(size || 1));
    var base = medianBase(2027, n);
    var base2026 = medianBase(2026, n);
    var income = Math.max(0, incomeWon || 0);
    // 선정기준 금액은 원 단위로 반올림한다(예: 2027년 4인 주거급여 3,326,345원, 교육급여 3,464,943원)
    var th = {
      livelihood: Math.round(base * 0.32),
      medical: Math.round(base * 0.40),
      housing: Math.round(base * 0.48),
      education: Math.round(base * 0.50),
      youth60: Math.round(base * 0.60),
      youth100: base
    };
    var youthStatus = income <= th.youth60 ? '60' : (income <= th.youth100 ? '100' : 'none');
    return {
      size: n, base: base, base2026: base2026, income: income,
      ratio: base > 0 ? income / base * 100 : 0,
      th: th,
      livelihood: income <= th.livelihood, medical: income <= th.medical,
      housing: income <= th.housing, education: income <= th.education,
      youth: youthStatus,
      livelihoodPay: income <= th.livelihood ? Math.max(0, th.livelihood - income) : 0
    };
  }

  function initMedianIncome() {
    var form = $('mi-form');
    if (!form) return;

    function calc() {
      var sizeEl = $('mi-size');
      var size = sizeEl ? parseFloat(sizeEl.value) : 4;
      var income = Math.max(0, num($('mi-income'))) * WON;
      var r = medianIncomeCalc(size, income);

      setText('res-mi-pct', pct(r.ratio, 1));
      setText('res-mi-base', money(r.base));
      setText('res-mi-base-2026', money(r.base2026));
      setText('res-mi-income', money(r.income));
      setText('res-mi-sub', '2027년 ' + r.size + '인 가구 기준 중위소득 ' + money(r.base) + ' · 소득인정액 ' + money(r.income));
      setWidth('res-mi-bar', r.ratio);
      var bar = $('res-mi-bar');
      if (bar && bar.parentNode) {
        bar.parentNode.className = 'meter' + (r.ratio > 100 ? ' bad' : (r.ratio > 60 ? ' warn' : ''));
      }
      var mb = $('res-mi-badge');
      if (mb) {
        if (r.livelihood) { mb.className = 'badge ok'; mb.textContent = '생계급여 32% 이하'; }
        else if (r.medical) { mb.className = 'badge ok'; mb.textContent = '의료급여 40% 이하'; }
        else if (r.housing) { mb.className = 'badge ok'; mb.textContent = '주거급여 48% 이하'; }
        else if (r.education) { mb.className = 'badge ok'; mb.textContent = '교육급여 50% 이하'; }
        else if (r.youth !== 'none') { mb.className = 'badge warn'; mb.textContent = '청년월세 100% 이하'; }
        else { mb.className = 'badge bad'; mb.textContent = '선정기준 초과'; }
      }

      function row(prefix, amount, ok) {
        var b = $(prefix + '-badge');
        if (b) { b.className = 'badge ' + (ok ? 'ok' : 'bad'); b.textContent = ok ? '대상' : '초과'; }
        setText(prefix + '-amt', money(amount));
        setText(prefix + '-gap', ok ? ('여유 ' + money(amount - r.income)) : ('초과 ' + money(r.income - amount)));
      }
      row('res-mi-live', r.th.livelihood, r.livelihood);
      row('res-mi-med', r.th.medical, r.medical);
      row('res-mi-hou', r.th.housing, r.housing);
      row('res-mi-edu', r.th.education, r.education);

      setText('res-mi-youth-amt', money(r.th.youth60) + ' / 개편 ' + money(r.th.youth100));
      var yb = $('res-mi-youth-badge');
      if (yb) {
        if (r.youth === '60') { yb.className = 'badge ok'; yb.textContent = '60% 이내'; }
        else if (r.youth === '100') { yb.className = 'badge warn'; yb.textContent = '개편 100% 이내'; }
        else { yb.className = 'badge bad'; yb.textContent = '초과'; }
      }
      setText('res-mi-youth-gap', r.youth !== 'none' ? ('100% 기준 여유 ' + money(r.th.youth100 - r.income)) : ('초과 ' + money(r.income - r.th.youth100)));

      setText('res-mi-live-pay', r.livelihood ? money(r.livelihoodPay) : '0원 (대상 아님)');

      var note = $('res-mi-note');
      if (note) {
        var msg = '기준 중위소득은 <b>2026년 7월 29일 보건복지부고시 제2026-157호</b>로 확정되어 2027년 1월 1일부터 적용됩니다. 선택한 ' + r.size + '인 가구 기준선은 2026년 ' + money(r.base2026) + '에서 <b>' + money(r.base - r.base2026) + ' 인상</b>(+6.7%)됐습니다. ';
        if (r.livelihood) msg += '생계급여는 선정기준에서 소득인정액을 뺀 차액을 채워 주므로 <b>월 ' + money(r.livelihoodPay) + '</b>이 예상 지급액입니다(부양의무자 기준 별도). ';
        else msg += '소득인정액이 생계급여 기준(32%)을 넘습니다. 부양의무자 기준은 연 소득 1억 3,000만원·일반재산 12억원 초과 시 제외되며, 주거·교육급여에는 적용되지 않습니다. ';
        msg += '청년월세 지원은 2027년부터 소득기준이 기준 중위소득 <b>60%→100%</b>로 확대 확정됐습니다(1인 청년 가구 기준, 원가구·재산 요건 별도).';
        note.className = 'note';
        note.innerHTML = msg;
      }
    }

    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
    calc();
  }

  /* ============================================================
     7) 2027 실수령액 · 연봉 (국민연금 10% · 장기요양 13.90%)
     ============================================================ */

  var NET_RATE = {
    2026: { pension: 0.0475, health: 0.03595, ltcOfHealth: 0.9448 / 7.19, emp: 0.009 },
    2027: { pension: 0.05, health: 0.03595, ltcOfHealth: 0.9994 / 7.19, emp: 0.009 }
  };

  function netPay(inp) {
    inp = inp || {};
    var mode = inp.mode === 'monthly' ? 'monthly' : 'annual';
    var amount = Math.max(0, inp.amount || 0);          // 만원
    var mealIn = Math.max(0, inp.meal || 0);            // 월 비과세 식대 (만원)
    var deps = Math.max(1, Math.round(inp.deps || 1));
    var year = inp.year === 2026 ? 2026 : 2027;
    var rt = NET_RATE[year];

    var annualGross = mode === 'annual' ? amount * WON : amount * WON * 12;
    var monthlyGross = annualGross / 12;
    var meal = Math.min(mealIn * WON, monthlyGross);
    var taxableMonthly = Math.max(0, monthlyGross - meal);

    var pensionBase = clamp(taxableMonthly, PENSION_BASE_MIN, PENSION_BASE_MAX);
    var pension = Math.floor(pensionBase * rt.pension);
    var health = Math.floor(taxableMonthly * rt.health / 10) * 10;
    var ltc = Math.floor(health * rt.ltcOfHealth / 10) * 10;
    var emp = Math.floor(taxableMonthly * rt.emp / 10) * 10;

    var grossForTax = annualGross - meal * 12;
    var labor = laborDeduction(grossForTax);
    var personal = 1500000 * deps;
    var pensionYear = pension * 12;
    var healthYear = (health + ltc) * 12;
    var taxBase = Math.max(0, grossForTax - labor - personal - pensionYear - healthYear);
    var calcTax = incomeTax(taxBase);
    var credit = earnedIncomeCredit(calcTax, grossForTax);
    var decided = Math.max(0, calcTax - credit - 130000);
    var local = decided * 0.1;
    var monthlyTax = decided / 12;
    var monthlyLocal = local / 12;
    var insurance = pension + health + ltc + emp;
    var totalDeduction = insurance + monthlyTax + monthlyLocal;
    var net = monthlyGross - totalDeduction;

    return {
      year: year, mode: mode, amount: amount, mealInput: mealIn, deps: deps,
      annualGross: annualGross, monthlyGross: monthlyGross, meal: meal, taxableMonthly: taxableMonthly,
      pensionBase: pensionBase, pension: pension, health: health, ltc: ltc, emp: emp,
      grossForTax: grossForTax, labor: labor, personal: personal, pensionYear: pensionYear,
      healthYear: healthYear, taxBase: taxBase, calcTax: calcTax, credit: credit, decided: decided,
      local: local, monthlyTax: monthlyTax, monthlyLocal: monthlyLocal, insurance: insurance,
      totalDeduction: totalDeduction, net: net, netAnnual: net * 12,
      deductionRatio: monthlyGross > 0 ? totalDeduction / monthlyGross * 100 : 0,
      pensionRate: rt.pension, ltcOfHealth: rt.ltcOfHealth
    };
  }

  function initNetPay() {
    var form = $('netpay-form');
    if (!form) return;

    function calc() {
      var modeEl = form.querySelector('input[name="np-mode"]:checked');
      var mode = modeEl ? modeEl.value : 'annual';
      var yearEl = form.querySelector('input[name="np-year"]:checked');
      var year = yearEl && yearEl.value === '2026' ? 2026 : 2027;
      var params = {
        mode: mode,
        amount: num($('np-amount')),
        meal: num($('np-meal')),
        deps: num($('np-deps'), 1),
        year: year
      };
      var r = netPay(params);
      if (r.annualGross <= 0) return;

      setText('res-np-net', money(r.net));
      setText('res-np-net-annual', money(r.netAnnual));
      setText('res-np-gross-monthly', money(r.monthlyGross));
      setText('res-np-gross-annual', money(r.annualGross));
      setText('res-np-deduction', money(r.totalDeduction));
      setText('res-np-ratio', pct(r.deductionRatio));
      setText('res-np-pension', money(r.pension));
      setText('res-np-health', money(r.health));
      setText('res-np-ltc', money(r.ltc));
      setText('res-np-emp', money(r.emp));
      setText('res-np-tax', money(r.monthlyTax));
      setText('res-np-local', money(r.monthlyLocal));
      setText('res-np-insurance', money(r.insurance));
      setText('res-np-taxable', money(r.taxableMonthly));
      setText('res-np-meal', money(r.meal));
      setText('res-np-deps', r.deps + '명');
      setText('np-amount-label', mode === 'annual' ? '연봉 (세전, 만원)' : '월급 (세전, 만원)');

      setText('res-np-year-badge', year === 2027 ? '2027년 요율' : '2026년 요율');
      var yb = $('res-np-year-badge');
      if (yb) yb.className = 'badge ' + (year === 2027 ? 'ok' : 'warn');
      setText('res-np-pension-label', '국민연금 (' + (year === 2027 ? '5.0%' : '4.75%') + ')');
      setText('res-np-ltc-label', '장기요양 (건보료의 ' + (year === 2027 ? '13.90%' : '13.14%') + ')');

      var other = netPay({ mode: mode, amount: params.amount, meal: params.meal, deps: params.deps, year: year === 2027 ? 2026 : 2027 });
      var r27 = year === 2027 ? r : other;
      var r26 = year === 2026 ? r : other;
      var dPension = r27.pension - r26.pension;
      var dLtc = r27.ltc - r26.ltc;
      var dNet = r26.net - r27.net;
      var diff = $('res-np-diff');
      if (diff) {
        diff.className = 'note';
        diff.innerHTML = '<b>2027년 요율(국민연금 10%·장기요양 13.90%)을 적용하면</b> 2026년 요율보다 국민연금이 월 ' + money(dPension) + ', 장기요양이 월 ' + money(dLtc) + ' 더 공제되어 월 실수령액이 <b>' + money(dNet) + ' 줄어듭니다.</b> (연 ' + money(dNet * 12) + ' 감소)';
      }

      var note = $('res-np-note');
      if (note) {
        note.className = 'note';
        note.innerHTML = (year === 2027
          ? '<b>2027년 요율</b>을 적용했습니다: 국민연금 총 10%(근로자 5.0%), 건강보험 7.19%(3.595% 동결), 장기요양 건보료의 13.90%(소득 대비 0.9994%), 고용보험 0.9%. 국민연금 기준소득월액 상한 659만원·하한 41만원(2026.7~2027.6)을 적용했습니다. '
          : '<b>2026년 요율</b>을 적용했습니다: 국민연금 총 9.5%(근로자 4.75%), 건강보험 7.19%(3.595%), 장기요양 건보료의 13.14%, 고용보험 0.9%. ') +
          '소득세는 근로소득공제·기본공제(' + r.deps + '명)·연금보험료공제·건강보험료 특별소득공제·표준세액공제를 반영한 <b>추정치</b>이며, 실제 공제액은 회사의 간이세액표·부양가족 구성·연말정산 결과에 따라 달라집니다.';
      }
    }

    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
    calc();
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

  var WishCalc = {
    yearEndTax: yearEndTax,
    medianBase: medianBase,
    medianIncomeCalc: medianIncomeCalc,
    netPay: netPay,
    laborDeduction: laborDeduction,
    incomeTax: incomeTax,
    earnedIncomeCredit: earnedIncomeCredit
  };
  if (typeof window !== 'undefined') window.WishCalc = WishCalc;
  if (typeof module !== 'undefined' && module.exports) module.exports = WishCalc;
  if (typeof document === 'undefined') return;

  function boot() {
    initLoan();
    initTax();
    initSalary();
    initSavings();
    initYearEndTax();
    initMedianIncome();
    initNetPay();
    initReset();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
