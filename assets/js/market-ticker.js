/*
	MarketTickerBar — live quotes from public endpoints (no API keys, no simulated ticks).

	Primary: Yahoo Finance chart v8 (indices / FX / yields).
	Browsers block Yahoo CORS, so the working path is the r.jina.ai reader (no keys).
	open.er-api.com is not used: its once-daily CLP fixing does not match the Yahoo spot.

	Session percent is (price - previousClose) / previousClose * 100.
	previousClose comes from meta.fulldayPrice - meta.fulldayChange so the
	percent squares with the price on screen. meta.chartPreviousClose is the
	anchor before the requested range (often several sessions) and is not
	yesterday's close.

	On failure: keep last good quote or show em-dash. Never invent drifting prices.
*/
(function () {
	'use strict';

	var REFRESH_MS = 45000;
	var FETCH_TIMEOUT_MS = 8000;
	/* Dead feeds (IPSA total-return froze for months) must not render as live. */
	var MAX_QUOTE_AGE_MS = 10 * 24 * 60 * 60 * 1000;

	/*
		LatAm notes (honest labeling):
		- IPSA → MXIPSAPC.SN (MSCI IPSA price index, sin dividendos, live).
		  SPIPSA.SN is the total-return series and flatlined on 2026-08-31.
		- COLCAP cash index not reliably listed → ICOLCAP.CL (iShares COLCAP ETF, public proxy)
		- S&P/BVL General not listed → ^SPBLSCPT (S&P Peru Select 20% Capped)
	*/
	var INSTRUMENTS = [
		{ id: 'spx', symbol: 'S&P 500', yahoo: '^GSPC', decimals: 2 },
		{ id: 'ndx', symbol: 'NASDAQ 100', yahoo: '^NDX', decimals: 2 },
		{ id: 'ipsa', symbol: 'IPSA', yahoo: 'MXIPSAPC.SN', decimals: 2 },
		{ id: 'colcap', symbol: 'ICOLCAP', yahoo: 'ICOLCAP.CL', decimals: 2 },
		{ id: 'bvl', symbol: 'Peru Select', yahoo: '^SPBLSCPT', decimals: 2 },
		{ id: 'usdclp', symbol: 'USD/CLP', yahoo: 'USDCLP=X', decimals: 2 },
		{ id: 'us10y', symbol: 'US 10Y', yahoo: '^TNX', decimals: 3 }
	];

	var state = {};
	var refreshTimer = null;
	var reducedMotion = false;

	INSTRUMENTS.forEach(function (item) {
		state[item.id] = {
			price: null,
			change: null,
			loaded: false
		};
	});

	function yahooChartUrl(symbol) {
		return 'https://query1.finance.yahoo.com/v8/finance/chart/' +
			encodeURIComponent(symbol) +
			'?interval=1d&range=5d';
	}

	function fetchWithTimeout(url, options) {
		options = options || {};
		var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
		var timer = window.setTimeout(function () {
			if (controller) controller.abort();
		}, FETCH_TIMEOUT_MS);

		return fetch(url, {
			mode: 'cors',
			cache: 'no-store',
			credentials: 'omit',
			signal: controller ? controller.signal : undefined,
			headers: options.headers || { Accept: 'application/json' }
		}).finally(function () {
			window.clearTimeout(timer);
		});
	}

	function parseJsonSafe(text) {
		try {
			return JSON.parse(text);
		} catch (e) {
			return null;
		}
	}

	/* Jina sometimes returns JSON, sometimes markdown with the JSON embedded. */
	function extractJsonPayload(text, depth) {
		if (depth > 4) return null;
		var direct = typeof text === 'string' ? parseJsonSafe(text) : text;
		if (direct && direct.chart) return direct;
		if (direct && direct.data && typeof direct.data.content === 'string') {
			var nested = extractJsonPayload(direct.data.content, (depth || 0) + 1);
			if (nested) return nested;
		}
		if (typeof text !== 'string') return null;
		var start = text.indexOf('{"chart"');
		if (start < 0) start = text.indexOf('{');
		var end = text.lastIndexOf('}');
		if (start < 0 || end <= start) return null;
		var sliced = text.slice(start, end + 1);
		if (sliced === text) return null;
		return extractJsonPayload(sliced, (depth || 0) + 1);
	}

	function readJsonResponse(res) {
		if (!res.ok) throw new Error('status');
		return res.text().then(function (text) {
			var payload = extractJsonPayload(text);
			if (!payload) throw new Error('parse');
			return payload;
		});
	}

	/* Direct first; silent CORS/network fallback via Jina reader (keyless). */
	function fetchPublicJson(url) {
		return fetchWithTimeout(url)
			.then(readJsonResponse)
			.catch(function () {
				var bridge = 'https://r.jina.ai/' + url;
				return fetchWithTimeout(bridge, { headers: { Accept: 'application/json' } })
					.then(readJsonResponse);
			})
			.catch(function () {
				return null; /* silent */
			});
	}

	function num(value) {
		if (value == null || value === '') return null;
		var n = Number(value);
		return isFinite(n) ? n : null;
	}

	function isStaleQuote(unixSeconds) {
		var ts = num(unixSeconds);
		if (ts == null) return false;
		return (Date.now() - ts * 1000) > MAX_QUOTE_AGE_MS;
	}

	/*
		Previous session close, in the same units as the price we display.
		Prefer Yahoo's official session move (fulldayPrice - fulldayChange).
		Daily bars are only a fallback: on FX the candle close is not the
		session previous close Yahoo publishes.
	*/
	function previousClose(meta, price, closes) {
		var abs = num(meta.fulldayChange);
		var sessionPrice = num(meta.fulldayPrice);
		if (abs != null) {
			var base = sessionPrice != null ? sessionPrice : price;
			var fromSession = base - abs;
			if (isFinite(fromSession) && fromSession !== 0) return fromSession;
		}

		var pctMeta = num(meta.regularMarketChangePercent);
		if (pctMeta != null && pctMeta > -100) {
			var fromPct = price / (1 + pctMeta / 100);
			if (isFinite(fromPct) && fromPct !== 0) return fromPct;
		}

		if (closes.length > 1) {
			var last = num(closes[closes.length - 1]);
			if (last != null && price !== 0 && Math.abs(last - price) / Math.abs(price) < 0.0005) {
				return num(closes[closes.length - 2]);
			}
			if (last != null && last !== 0 && last !== price) return last;
		}

		/* A single bar's chartPreviousClose is that bar's prior close. */
		if (closes.length === 1) return num(meta.chartPreviousClose);
		return null;
	}

	function extractYahooQuote(chartJson) {
		var result = chartJson && chartJson.chart && chartJson.chart.result && chartJson.chart.result[0];
		if (!result) return null;

		var meta = result.meta || {};
		if (isStaleQuote(meta.regularMarketTime)) return null;

		var quote = result.indicators && result.indicators.quote && result.indicators.quote[0];
		var closes = quote && quote.close
			? quote.close.filter(function (v) { return v != null && isFinite(v); })
			: [];

		var price = num(meta.regularMarketPrice);
		if (price == null) price = num(meta.fulldayPrice);
		if (price == null && closes.length) price = num(closes[closes.length - 1]);
		if (price == null) return null;

		var prev = previousClose(meta, price, closes);
		if (prev == null || !isFinite(prev) || prev === 0) {
			return { price: price, change: null };
		}

		return {
			price: price,
			change: ((price - prev) / prev) * 100
		};
	}

	function fetchYahooInstrument(instrument) {
		function once() {
			return fetchPublicJson(yahooChartUrl(instrument.yahoo))
				.then(function (json) {
					return extractYahooQuote(json);
				});
		}
		/* Parallel Jina calls drop individual symbols; one delayed retry recovers them. */
		return once().then(function (quote) {
			if (quote) return quote;
			return new Promise(function (resolve) {
				window.setTimeout(function () {
					once().then(resolve);
				}, 900);
			});
		});
	}

	function formatPrice(value, decimals) {
		if (value == null || !isFinite(value)) return '—';
		return Number(value).toLocaleString('en-US', {
			minimumFractionDigits: decimals,
			maximumFractionDigits: decimals
		});
	}

	/* Color, arrow and text all follow the 2-decimal value actually shown. */
	function roundChange(change) {
		if (change == null || !isFinite(change)) return null;
		var rounded = Number(change.toFixed(2));
		return rounded === 0 ? 0 : rounded;
	}

	function direction(change) {
		var rounded = roundChange(change);
		if (rounded == null || rounded === 0) return 'flat';
		return rounded > 0 ? 'up' : 'down';
	}

	function formatChange(change) {
		var rounded = roundChange(change);
		if (rounded == null) return '—';
		var sign = rounded > 0 ? '+' : '';
		return sign + rounded.toFixed(2) + '%';
	}

	function arrow(change) {
		var dir = direction(change);
		if (dir === 'up') return '▲';
		if (dir === 'down') return '▼';
		return '•';
	}

	function buildItem(instrument) {
		var el = document.createElement('div');
		el.className = 'ticker-item is-pending';
		el.setAttribute('data-id', instrument.id);
		el.setAttribute('title', instrument.yahoo);
		el.innerHTML =
			'<span class="ticker-item__symbol">' + instrument.symbol + '</span>' +
			'<span class="ticker-item__price mono-num">—</span>' +
			'<span class="ticker-item__change is-flat">' +
				'<span class="ticker-item__arrow" aria-hidden="true">•</span>' +
				'<span class="ticker-item__pct mono-num">—</span>' +
			'</span>';
		return el;
	}

	function paintItem(el, instrument, quote, flash) {
		var changeEl = el.querySelector('.ticker-item__change');
		var priceEl = el.querySelector('.ticker-item__price');
		var arrowEl = el.querySelector('.ticker-item__arrow');
		var pctEl = el.querySelector('.ticker-item__pct');

		if (!quote || quote.price == null) {
			el.classList.add('is-pending');
			priceEl.textContent = '—';
			arrowEl.textContent = '•';
			pctEl.textContent = '—';
			changeEl.className = 'ticker-item__change is-flat';
			return;
		}

		el.classList.remove('is-pending');
		var dir = direction(quote.change);
		priceEl.textContent = formatPrice(quote.price, instrument.decimals);
		arrowEl.textContent = arrow(quote.change);
		pctEl.textContent = formatChange(quote.change);
		changeEl.className = 'ticker-item__change is-' + dir;

		if (flash && !reducedMotion && dir !== 'flat') {
			el.classList.remove('is-flash-up', 'is-flash-down');
			void el.offsetWidth;
			el.classList.add(dir === 'down' ? 'is-flash-down' : 'is-flash-up');
			window.setTimeout(function () {
				el.classList.remove('is-flash-up', 'is-flash-down');
			}, 420);
		}
	}

	function renderTrack(track) {
		track.innerHTML = '';
		INSTRUMENTS.forEach(function (instrument) {
			track.appendChild(buildItem(instrument));
		});
		INSTRUMENTS.forEach(function (instrument) {
			var clone = buildItem(instrument);
			clone.setAttribute('aria-hidden', 'true');
			track.appendChild(clone);
		});
	}

	function paintAll(changedIds) {
		changedIds = changedIds || {};
		document.querySelectorAll('.market-bar__track .ticker-item').forEach(function (el) {
			var id = el.getAttribute('data-id');
			var instrument = INSTRUMENTS.filter(function (item) { return item.id === id; })[0];
			if (!instrument) return;
			paintItem(el, instrument, state[id].loaded ? state[id] : null, !!changedIds[id]);
		});
	}

	function applyQuote(id, quote) {
		if (!quote || quote.price == null || !isFinite(quote.price)) return false;
		var prev = state[id];
		var changed = !prev.loaded ||
			prev.price !== quote.price ||
			prev.change !== quote.change;
		state[id] = {
			price: quote.price,
			change: quote.change,
			loaded: true
		};
		return changed;
	}

	function refreshQuotes() {
		var changedIds = {};

		var jobs = INSTRUMENTS.map(function (instrument, index) {
			return new Promise(function (resolve) {
				window.setTimeout(resolve, index * 180);
			}).then(function () {
				return fetchYahooInstrument(instrument);
			}).then(function (quote) {
				if (applyQuote(instrument.id, quote)) {
					var flash = {};
					flash[instrument.id] = true;
					changedIds[instrument.id] = true;
					paintAll(flash);
				}
			});
		});

		return Promise.all(jobs).then(function () {
			return changedIds;
		});
	}

	function startPolling() {
		if (refreshTimer) window.clearInterval(refreshTimer);
		refreshTimer = window.setInterval(function () {
			if (document.hidden) return;
			refreshQuotes();
		}, REFRESH_MS);
	}

	function init() {
		var bar = document.getElementById('market-bar');
		var track = document.getElementById('market-ticker-track');
		if (!bar || !track) return;

		reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (reducedMotion) bar.classList.add('is-reduced-motion');

		renderTrack(track);
		paintAll({});
		refreshQuotes();
		startPolling();

		document.addEventListener('visibilitychange', function () {
			if (!document.hidden) refreshQuotes();
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();
