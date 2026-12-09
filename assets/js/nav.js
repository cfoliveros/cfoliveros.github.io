/*
	In-page navigation.
	Scroll targets the section heading, placed just below the sticky
	ticker + navbar. The active link follows that same line.
*/
(function () {
	'use strict';

	var GAP = 12;
	var lockedId = null;
	var token = 0;
	var userMoved = false;
	var animating = false;

	function prefersReducedMotion() {
		return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	function syncChrome() {
		var market = document.querySelector('.market-bar');
		var bar = document.querySelector('.topbar');
		var root = document.documentElement;
		/* Drop the inline size so a taller wrap can shrink again on resize or language change. */
		root.style.removeProperty('--market-bar-h');
		root.style.removeProperty('--header-h');
		if (market) root.style.setProperty('--market-bar-h', market.offsetHeight + 'px');
		if (bar) root.style.setProperty('--header-h', bar.offsetHeight + 'px');
		syncEndSpace();
	}

	function syncEndSpace() {
		var section = document.getElementById('Contacto');
		var head = section && section.querySelector('.section-head');
		var main = document.getElementById('main');
		if (!head || !main) return;
		var spacer = document.getElementById('nav-end-spacer');
		if (!spacer) {
			spacer = document.createElement('div');
			spacer.id = 'nav-end-spacer';
			spacer.setAttribute('aria-hidden', 'true');
			spacer.style.cssText = 'height:0;pointer-events:none;';
			main.appendChild(spacer);
		}
		var current = spacer.offsetHeight;
		var chrome = chromeBottom();
		var headDoc = head.getBoundingClientRect().top + window.pageYOffset;
		var docEnd = Math.max(
			document.documentElement.scrollHeight,
			document.body ? document.body.scrollHeight : 0
		);
		var below = docEnd - current - headDoc;
		var needed = window.innerHeight - chrome - GAP;
		var extra = Math.max(0, Math.ceil(needed - below));
		if (Math.abs(extra - current) > 1) spacer.style.height = extra + 'px';
	}

	function chromeBottom() {
		var market = document.querySelector('.market-bar');
		var bar = document.querySelector('.topbar');
		var bottom = 0;
		if (market) bottom = Math.max(bottom, market.getBoundingClientRect().bottom);
		if (bar) bottom = Math.max(bottom, bar.getBoundingClientRect().bottom);
		return bottom;
	}

	function maxScrollTop() {
		var doc = document.documentElement;
		var body = document.body;
		var height = Math.max(doc.scrollHeight, body ? body.scrollHeight : 0);
		return Math.max(0, height - window.innerHeight);
	}

	function decodeId(raw) {
		if (!raw) return '';
		try { return decodeURIComponent(raw); }
		catch (e) { return raw; }
	}

	function hashId() {
		var hash = window.location.hash;
		if (!hash || hash === '#') return '';
		return decodeId(hash.slice(1));
	}

	function navLinks() {
		return Array.prototype.slice.call(
			document.querySelectorAll('.topbar a.brand[href^="#"], .topbar nav a[href^="#"]')
		);
	}

	function resolveTarget(id) {
		var el = document.getElementById(id);
		if (!el) return null;
		if (id === 'top' || id === 'home' || el.classList.contains('hero')) {
			return { key: 'home', mode: 'pageTop' };
		}
		var section = el.closest ? el.closest('section') : null;
		if (section && section.classList.contains('hero')) {
			return { key: 'home', mode: 'pageTop' };
		}
		var useHead = el.classList.contains('section') || el.classList.contains('alias-anchor');
		if (useHead && section) {
			return {
				key: section.id || id,
				mode: 'head',
				node: section.querySelector('.section-head') || section.querySelector('.section-title') || section
			};
		}
		return {
			key: (section && section.id) || id,
			mode: 'head',
			node: el
		};
	}

	function desiredScrollTop(id) {
		var target = resolveTarget(id);
		if (!target) return null;
		if (target.mode === 'pageTop') return 0;
		var top = target.node.getBoundingClientRect().top + window.pageYOffset - chromeBottom() - GAP;
		if (top < 0) top = 0;
		var max = maxScrollTop();
		if (top > max) top = max;
		return top;
	}

	function jumpTo(top) {
		var root = document.documentElement;
		var prev = root.style.scrollBehavior;
		root.style.scrollBehavior = 'auto';
		window.scrollTo(0, top);
		root.style.scrollBehavior = prev;
	}

	function updateCurrent() {
		var links = navLinks();
		if (!links.length) return;
		var line = chromeBottom() + GAP + 64;
		var currentKey = 'home';
		var lastKey = 'home';
		var i;
		for (i = 0; i < links.length; i++) {
			var id = decodeId(links[i].getAttribute('href').slice(1));
			var target = resolveTarget(id);
			if (!target) continue;
			lastKey = target.key || id;
			if (target.mode === 'pageTop' || !target.node) continue;
			if (target.node.getBoundingClientRect().top <= line) currentKey = target.key || id;
		}
		if (maxScrollTop() > 2 && window.pageYOffset >= maxScrollTop() - 2) currentKey = lastKey;
		for (i = 0; i < links.length; i++) {
			var linkId = decodeId(links[i].getAttribute('href').slice(1));
			var resolved = resolveTarget(linkId);
			var key = resolved ? (resolved.key || linkId) : linkId;
			if (key === currentKey) links[i].setAttribute('aria-current', 'true');
			else links[i].removeAttribute('aria-current');
		}
	}

	function alignNow(id) {
		var top = desiredScrollTop(id);
		if (top == null) return;
		if (Math.abs(window.pageYOffset - top) > 1) jumpTo(top);
		updateCurrent();
	}

	function ensureLayoutWatch() {
		if (ensureLayoutWatch.bound) return;
		ensureLayoutWatch.bound = true;

		function align() {
			if (userMoved) {
				lockedId = null;
				userMoved = false;
				token++;
				return;
			}
			if (!lockedId || animating) return;
			alignNow(lockedId);
		}

		window.addEventListener('load', align);
		document.addEventListener('load', function (event) {
			var t = event.target;
			if (t && t.tagName === 'IMG') align();
		}, true);
		document.addEventListener('error', function (event) {
			var t = event.target;
			if (t && t.tagName === 'IMG') align();
		}, true);

		if ('ResizeObserver' in window) {
			var ro = new ResizeObserver(align);
			var main = document.getElementById('main');
			var gallery = document.querySelector('.congress-gallery');
			if (main) ro.observe(main);
			if (gallery) ro.observe(gallery);
		}
	}

	function easeOutCubic(t) {
		return 1 - Math.pow(1 - t, 3);
	}

	function travelMs(distance) {
		var ms = 500 + Math.min(distance, 7000) * 0.16;
		if (ms < 560) ms = 560;
		if (ms > 1280) ms = 1280;
		return ms;
	}

	function place(y) {
		var max = maxScrollTop();
		if (y < 0) y = 0;
		if (y > max) y = max;
		window.scrollTo({ top: y, left: 0, behavior: 'auto' });
	}

	/*
		Own the travel with requestAnimationFrame. A CSS or element
		smooth scroll is cancelled by the next scroll or by a layout
		shift (images), and the page then stops in the previous section.
		Each frame writes an absolute position, remeasures the heading,
		and if the glide is cut short before the target, continues.
		A hard snap is only the last resort when motion cannot proceed.
	*/
	function glideTo(id, myToken, attempt) {
		var start = window.pageYOffset;
		var dest = desiredScrollTop(id);
		if (dest == null) {
			animating = false;
			document.documentElement.style.scrollBehavior = '';
			return;
		}
		var distance = Math.abs(dest - start);
		if (distance <= 2) {
			animating = false;
			document.documentElement.style.scrollBehavior = '';
			alignNow(id);
			ensureLayoutWatch();
			return;
		}

		document.documentElement.style.scrollBehavior = 'auto';
		var duration = travelMs(distance);
		var t0 = 0;
		var stuck = 0;
		var lastY = start;

		function stopOwned() {
			animating = false;
			document.documentElement.style.scrollBehavior = '';
			if (userMoved) lockedId = null;
			updateCurrent();
		}

		function frame(now) {
			if (myToken !== token || userMoved) {
				stopOwned();
				return;
			}
			if (!t0) t0 = now;
			var live = desiredScrollTop(id);
			if (live == null) live = dest;
			var t = (now - t0) / duration;
			if (t < 0) t = 0;
			if (t > 1) t = 1;
			place(start + (live - start) * easeOutCubic(t));
			var actual = window.pageYOffset;
			var remain = Math.abs(live - actual);
			if (t < 0.92 && remain > 24 && Math.abs(actual - lastY) < 0.5) stuck++;
			else stuck = 0;
			lastY = actual;
			if (stuck >= 6) {
				animating = false;
				document.documentElement.style.scrollBehavior = '';
				alignNow(id);
				ensureLayoutWatch();
				return;
			}
			if (t < 1) {
				window.requestAnimationFrame(frame);
				return;
			}
			var end = desiredScrollTop(id);
			var error = end == null ? 0 : Math.abs(window.pageYOffset - end);
			if (error > 24 && attempt < 4 && myToken === token && !userMoved) {
				glideTo(id, myToken, attempt + 1);
				return;
			}
			animating = false;
			document.documentElement.style.scrollBehavior = '';
			alignNow(id);
			ensureLayoutWatch();
		}

		window.requestAnimationFrame(frame);
	}

	function scrollToSectionId(id, behavior) {
		if (!document.getElementById(id)) return false;
		token++;
		var myToken = token;
		userMoved = false;
		lockedId = id;
		animating = true;
		syncChrome();
		var top = desiredScrollTop(id);
		if (top == null) {
			animating = false;
			return false;
		}

		var delta = Math.abs(top - window.pageYOffset);
		var instant = behavior === 'instant' || prefersReducedMotion() || delta <= 2;
		if (instant) {
			animating = false;
			document.documentElement.style.scrollBehavior = '';
			jumpTo(top);
			updateCurrent();
			ensureLayoutWatch();
			return true;
		}

		glideTo(id, myToken, 0);
		return true;
	}

	function setLocationHash(id) {
		var hash = '#' + encodeURIComponent(id);
		if (window.location.hash === hash) return;
		if (window.history && window.history.pushState) {
			window.history.pushState(null, '', window.location.pathname + window.location.search + hash);
		} else {
			window.location.hash = hash;
		}
	}

	function onHashNav() {
		var id = hashId();
		if (!id) {
			token++;
			userMoved = false;
			lockedId = 'top';
			jumpTo(0);
			updateCurrent();
			return;
		}
		scrollToSectionId(id, prefersReducedMotion() ? 'instant' : 'smooth');
	}

	function bindInPageNav() {
		document.addEventListener('click', function (event) {
			if (event.defaultPrevented) return;
			if (event.button !== 0) return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			var link = event.target.closest ? event.target.closest('a[href^="#"]') : null;
			if (!link || link.getAttribute('target') === '_blank') return;
			var raw = link.getAttribute('href');
			if (!raw || raw === '#') return;
			var id = decodeId(raw.slice(1));
			if (!document.getElementById(id)) return;
			event.preventDefault();
			setLocationHash(id);
			scrollToSectionId(id);
		});

		window.addEventListener('hashchange', onHashNav);
	}

	function bindUserInput() {
		function mark(event) {
			var target = event.target;
			if (target && target.closest && target.closest('input, textarea, select, button')) return;
			userMoved = true;
		}
		window.addEventListener('wheel', function () { userMoved = true; }, { passive: true });
		window.addEventListener('touchmove', function () { userMoved = true; }, { passive: true });
		window.addEventListener('keydown', function (event) {
			var k = event.key;
			if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'PageDown' || k === 'PageUp' || k === 'Home' || k === 'End' || k === ' ') {
				mark(event);
			}
		});
	}

	function bindChrome() {
		function onChrome() {
			syncChrome();
			if (lockedId && !userMoved && !animating) alignNow(lockedId);
			else updateCurrent();
		}
		syncChrome();
		window.addEventListener('resize', onChrome);
		document.addEventListener('site:langchange', function () {
			window.requestAnimationFrame(function () {
				window.requestAnimationFrame(onChrome);
			});
		});
		if (document.fonts && document.fonts.ready) {
			document.fonts.ready.then(onChrome);
		}
		if ('ResizeObserver' in window) {
			var ro = new ResizeObserver(onChrome);
			var market = document.querySelector('.market-bar');
			var bar = document.querySelector('.topbar');
			if (market) ro.observe(market);
			if (bar) ro.observe(bar);
		}
	}

	function bindMenu() {
		var bar = document.querySelector('.topbar');
		var btn = document.querySelector('.nav-toggle');
		if (!bar || !btn) return;

		function sync() {
			var open = bar.classList.contains('is-open');
			btn.setAttribute('aria-expanded', open ? 'true' : 'false');
			var showOpen = btn.querySelector('.nav-toggle__open');
			var showClose = btn.querySelector('.nav-toggle__close');
			if (showOpen) showOpen.hidden = open;
			if (showClose) showClose.hidden = !open;
		}

		function close() {
			bar.classList.remove('is-open');
			sync();
		}

		btn.addEventListener('click', function () {
			bar.classList.toggle('is-open');
			sync();
		});

		document.addEventListener('click', function (event) {
			if (!bar.classList.contains('is-open')) return;
			if (event.target.closest && event.target.closest('#site-nav a')) {
				close();
				return;
			}
			if (bar.contains(event.target)) return;
			close();
		});

		document.addEventListener('keydown', function (event) {
			if (event.key === 'Escape') close();
		});

		window.addEventListener('resize', function () {
			if (window.innerWidth > 760) close();
		});

		sync();
	}

	function boot() {
		if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
		bindMenu();
		bindChrome();
		bindUserInput();
		bindInPageNav();
		ensureLayoutWatch();
		var id = hashId();
		if (id && document.getElementById(id)) scrollToSectionId(id, 'instant');
		else updateCurrent();
		var spyQueued = false;
		window.addEventListener('scroll', function () {
			if (spyQueued) return;
			spyQueued = true;
			window.requestAnimationFrame(function () {
				spyQueued = false;
				updateCurrent();
			});
		}, { passive: true });
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', boot);
	} else {
		boot();
	}
})();
