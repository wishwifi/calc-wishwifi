/* calc.wishwifi.com — 공유 바
   카카오톡·모바일 기본 공유(navigator.share) / 링크 복사 / X 공유
   작성: 위시 와이파이 (wishwifi.com) */
(function () {
  'use strict';

  var FALLBACK_URL = 'https://calc.wishwifi.com/';
  var toastEl = null;
  var toastTimer = null;

  /* ---------- 값 읽기 ---------- */
  function metaContent(selector) {
    var el = document.querySelector(selector);
    return el && el.content ? String(el.content).trim() : '';
  }

  function pageUrl() {
    var link = document.querySelector('link[rel="canonical"]');
    var href = link ? String(link.href || '').trim() : '';
    if (/^https?:\/\//i.test(href)) return href;
    var og = metaContent('meta[property="og:url"]');
    if (/^https?:\/\//i.test(og)) return og;
    var here = (location.origin + location.pathname).replace(/#.*$/, '');
    return /^https?:\/\//i.test(here) ? here : FALLBACK_URL;
  }

  function shareTitle() {
    return metaContent('meta[property="og:title"]') || document.title || '위시 와이파이 계산기';
  }

  function shareSummary() {
    var text = metaContent('meta[property="og:description"]') || metaContent('meta[name="description"]');
    if (!text) return '';
    text = text.replace(/\s+/g, ' ').trim();
    return text.length > 110 ? text.slice(0, 107).replace(/[\s,·.]+$/, '') + '…' : text;
  }

  function xIntentUrl() {
    var bar = document.querySelector('.share-bar-title');
    var short = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
    if (!short) short = shareTitle().split(' | ')[0].trim();
    var summary = shareSummary();
    var body = summary ? short + ' — ' + summary : short;
    return 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(body) +
      '&url=' + encodeURIComponent(pageUrl());
  }

  /* ---------- 토스트 ---------- */
  function toast(message) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'share-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add('show');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove('show');
    }, 2800);
  }

  /* ---------- 링크 복사 ---------- */
  function legacyCopy(url, okMessage) {
    var area = document.createElement('textarea');
    area.value = url;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    var copied = false;
    try {
      area.select();
      area.setSelectionRange(0, area.value.length);
      copied = document.execCommand('copy');
    } catch (e) {
      copied = false;
    }
    document.body.removeChild(area);
    toast(copied ? okMessage : '주소창의 링크를 길게 눌러 복사해 주세요.');
  }

  function copyLink(okMessage) {
    var url = pageUrl();
    var message = okMessage || '링크를 복사했어요. 카카오톡 대화창에 붙여넣으면 됩니다.';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        toast(message);
      }, function () {
        legacyCopy(url, message);
      });
      return;
    }
    legacyCopy(url, message);
  }

  /* ---------- 카카오톡 / 모바일 기본 공유 ---------- */
  function nativeShare() {
    var data = { title: shareTitle(), url: pageUrl() };
    var summary = shareSummary();
    if (summary) data.text = summary;

    if (navigator.share) {
      try {
        var result = navigator.share(data);
        if (result && typeof result.catch === 'function') {
          result.catch(function (err) {
            if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return;
            copyLink();
          });
        }
        return;
      } catch (e) {
        /* 아래 복사 안내로 넘어간다 */
      }
    }
    copyLink('링크를 복사했어요. 카카오톡 대화창에 붙여넣어 보내 주세요.');
  }

  /* ---------- 연결 ---------- */
  function wire(bar) {
    var buttons = bar.querySelectorAll('[data-share]');
    for (var i = 0; i < buttons.length; i++) {
      var el = buttons[i];
      var kind = el.getAttribute('data-share');
      if (kind === 'x') {
        el.setAttribute('href', xIntentUrl());
        continue;
      }
      el.addEventListener('click', function (event) {
        event.preventDefault();
        var type = this.getAttribute('data-share');
        if (type === 'copy') copyLink();
        else if (type === 'native') nativeShare();
      });
    }
  }

  function init() {
    var bars = document.querySelectorAll('[data-share-bar]');
    for (var i = 0; i < bars.length; i++) wire(bars[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
