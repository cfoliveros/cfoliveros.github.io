/*
	Lightweight i18n for Carlos Oliveros static site
	Storage key: site_lang | Locales: en, es
*/
(function () {
	'use strict';

	var STORAGE_KEY = 'site_lang';
	var SUPPORTED = { en: true, es: true };
	var DEFAULT_LANG = 'en';
	var cache = {};
	var currentLang = null;

	function getByPath(obj, path) {
		if (!obj || !path) return null;
		return path.split('.').reduce(function (acc, key) {
			return acc && acc[key] != null ? acc[key] : null;
		}, obj);
	}

	function resolveLang() {
		try {
			var params = new URLSearchParams(window.location.search);
			var fromQuery = (params.get('lang') || '').toLowerCase();
			if (SUPPORTED[fromQuery]) return fromQuery;
		} catch (e) { /* ignore */ }

		var path = (window.location.pathname || '').toLowerCase();
		if (path.indexOf('index_es') !== -1 || /\/es\/?$/.test(path) || path.indexOf('/es/') !== -1) {
			return 'es';
		}

		try {
			var stored = (localStorage.getItem(STORAGE_KEY) || '').toLowerCase();
			if (SUPPORTED[stored]) return stored;
		} catch (e) { /* ignore */ }

		var nav = ((navigator.language || navigator.userLanguage || '') + '').toLowerCase();
		if (nav.indexOf('es') === 0) return 'es';
		return DEFAULT_LANG;
	}

	function loadDictionary(lang) {
		if (cache[lang]) {
			return Promise.resolve(cache[lang]);
		}
		// Version query + no-store so local/CDN refreshes pick up copy edits
		return fetch('assets/i18n/' + lang + '.json?v=20261208u', { cache: 'no-store' })
			.then(function (res) {
				if (!res.ok) throw new Error('Failed to load i18n: ' + lang);
				return res.json();
			})
			.then(function (dict) {
				cache[lang] = dict;
				return dict;
			});
	}

	function setMeta(name, content, attr) {
		if (!content) return;
		attr = attr || 'name';
		var el = document.querySelector('meta[' + attr + '="' + name + '"]');
		if (!el) {
			el = document.createElement('meta');
			el.setAttribute(attr, name);
			document.head.appendChild(el);
		}
		el.setAttribute('content', content);
	}

	function setLinkHref(rel, href, hreflang) {
		var selector = 'link[rel="' + rel + '"]' + (hreflang ? '[hreflang="' + hreflang + '"]' : ':not([hreflang])');
		var el = document.querySelector(selector);
		if (!el) {
			el = document.createElement('link');
			el.setAttribute('rel', rel);
			if (hreflang) el.setAttribute('hreflang', hreflang);
			document.head.appendChild(el);
		}
		el.setAttribute('href', href);
	}

	function applyAttributes(el, dict) {
		var raw = el.getAttribute('data-i18n-attr');
		if (!raw) return;
		raw.split(';').forEach(function (pair) {
			var parts = pair.split(':');
			if (parts.length < 2) return;
			var attr = parts[0].trim();
			var key = parts.slice(1).join(':').trim();
			var val = getByPath(dict, key);
			if (val != null) el.setAttribute(attr, val);
		});
	}

	function applyTranslations(dict, lang) {
		document.documentElement.lang = lang;

		document.querySelectorAll('[data-i18n]').forEach(function (el) {
			var val = getByPath(dict, el.getAttribute('data-i18n'));
			if (val != null) el.textContent = val;
		});

		document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
			var val = getByPath(dict, el.getAttribute('data-i18n-html'));
			if (val != null) el.innerHTML = val;
		});

		document.querySelectorAll('[data-i18n-href]').forEach(function (el) {
			var val = getByPath(dict, el.getAttribute('data-i18n-href'));
			if (val != null) el.setAttribute('href', val);
		});

		document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
			applyAttributes(el, dict);
		});

		if (dict.meta) {
			if (dict.meta.title) document.title = dict.meta.title;
			setMeta('description', dict.meta.description);
			setMeta('og:title', dict.meta.title, 'property');
			setMeta('og:description', dict.meta.description, 'property');
			setMeta('og:locale', lang === 'es' ? 'es_CL' : 'en_US', 'property');
			setMeta('twitter:title', dict.meta.title);
			setMeta('twitter:description', dict.meta.description);
		}

		document.querySelectorAll('#main .close').forEach(function (el) {
			if (dict.ui && dict.ui.close) el.textContent = dict.ui.close;
		});

		document.querySelectorAll('[data-set-lang]').forEach(function (btn) {
			var btnLang = btn.getAttribute('data-set-lang');
			var isActive = btnLang === lang;
			btn.classList.toggle('active', isActive);
			btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
		});

		var jsonLd = document.getElementById('person-jsonld');
		if (jsonLd && dict.seo && dict.seo.jsonLd) {
			jsonLd.textContent = JSON.stringify(dict.seo.jsonLd);
		}
	}

	function syncUrl(lang) {
		try {
			var url = new URL(window.location.href);
			url.searchParams.set('lang', lang);
			var next = url.pathname + '?' + url.searchParams.toString() + url.hash;
			window.history.replaceState(null, '', next);
		} catch (e) { /* ignore */ }
	}

	function setLang(lang, options) {
		options = options || {};
		if (!SUPPORTED[lang]) lang = DEFAULT_LANG;

		var wrapper = document.getElementById('wrapper');
		if (wrapper && !options.initial) wrapper.classList.add('is-lang-switching');

		return loadDictionary(lang)
			.then(function (dict) {
				try {
					localStorage.setItem(STORAGE_KEY, lang);
				} catch (e) { /* ignore */ }
				currentLang = lang;
				applyTranslations(dict, lang);
				if (options.updateUrl !== false) syncUrl(lang);
				document.dispatchEvent(new CustomEvent('site:langchange', { detail: { lang: lang } }));
			})
			.catch(function () {
				/* silent: keep last known language UI */
			})
			.finally(function () {
				if (wrapper) {
					window.setTimeout(function () {
						wrapper.classList.remove('is-lang-switching');
					}, options.initial ? 0 : 180);
				}
			});
	}

	function bindSwitcher() {
		document.addEventListener('click', function (event) {
			var btn = event.target.closest('[data-set-lang]');
			if (!btn) return;
			event.preventDefault();
			var lang = btn.getAttribute('data-set-lang');
			if (lang && lang !== currentLang) setLang(lang);
		});
	}

	function honorReducedMotion() {
		var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (!reduce) return;
		document.querySelectorAll('video').forEach(function (video) {
			try {
				video.pause();
				video.removeAttribute('autoplay');
			} catch (e) { /* ignore */ }
		});
	}

	function init() {
		bindSwitcher();
		honorReducedMotion();
		var lang = resolveLang();
		setLang(lang, { initial: true, updateUrl: true });
	}

	window.SiteI18n = {
		setLang: setLang,
		getLang: function () { return currentLang; },
		resolveLang: resolveLang,
		STORAGE_KEY: STORAGE_KEY
	};

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();
