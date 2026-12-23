/* decor.js - the room, dressed for the season.
 *
 * A Christmas tree stands in the bottom-left corner from cat_tree_from to
 * cat_tree_to ('MM-DD', the window may wrap past New Year), with presents under
 * it from cat_presents_from. It is part of the room, not an animation: it stays
 * up day and night and through every scene, and Lili walks in front of it.
 *
 * WHERE IT LIVES. In #cat_props_back, the layer behind the forecast text, so it
 * never covers a number - but in nodes of its own, not in Props' pool. Props
 * empties its pool at the start and the end of every scene; the tree must not
 * blink out with it.
 *
 * WHERE IT STANDS. Its top stays under the "afternoon" forecast: about 36% of the
 * stage wide, which makes it about 22% of the stage tall on a 16:9 phone, from
 * roughly 77% down to her floor. The free corner is exactly that big.
 *
 * THE LIGHTS twinkle in three groups from a slow timer of its own (4 fps, only
 * the tree repaints). Not a CSS animation: that would repaint at 60 fps on a
 * phone that is on all day. In the quiet hours, while hidden, or outside the
 * season the timer is off; asleep, the lights stay lit and still.
 *
 * STEPPING ASIDE. A scene that puts up a backdrop of its own where the tree
 * stands (a window, the desk) would otherwise draw it over the tree. The tree
 * fades out for that scene and comes back when Props is cleared at its end.
 * Flat things on the floor (snow, a drift, a patch of sun) do not count: snow
 * in front of the stand is what snow does.
 *
 * THE SEASON also changes what she wears: cat.js asks season() and tells the
 * wardrobe, and the <html> class lili-xmas switches her warm hat to a Santa hat
 * and her scarf to a striped one with a bell (the .xm-on / .xm-off groups in
 * cat.svg and props.js). Same garments, so every winter scene that takes her
 * hat off or loses her scarf still works - it just loses the Christmas one.  */

var Decor = (function () {
	var TREE_W = 36;          /* % of the stage width                          */
	var TREE_AR = 130 / 120;  /* the art's height over its width               */
	var TREE_FOOT = 127 / 130;/* where the stand's foot is in the art          */
	var GIFTS_W = 30, GIFTS_AR = 70 / 130;
	var FLOOR = 98.6;         /* % of the stage height the foot stands on      */
	var PREVIEW_MS = 10 * 60 * 1000;
	var CLASS = 'lili-xmas';

	var box = null, treeNode = null, giftsNode = null, lights = [];
	var shown = { tree: false, gifts: false, night: null };
	var quiet = false, aside = false, timer = null, broken = false;
	var previewUntil = 0;

	/* ---- the calendar ---- */

	function pad(n) { return (n < 10 ? '0' : '') + n; }
	function md(date) { return pad(date.getMonth() + 1) + '-' + pad(date.getDate()); }

	/* 'MM-DD' strings compare correctly as strings; a window that wraps past
	 * New Year (12-11 .. 01-08) is the two ends joined. */
	function within(d, from, to) {
		if (!from || !to) return false;
		return from <= to ? (d >= from && d <= to) : (d >= from || d <= to);
	}
	function cfg(name) {
		var v = typeof window !== 'undefined' ? window[name] : undefined;
		return typeof v === 'string' ? v : '';
	}

	function previewing() { return previewUntil > Date.now(); }

	function season(date) {
		if (previewing()) return true;
		return within(md(date || new Date()), cfg('cat_tree_from'), cfg('cat_tree_to'));
	}
	function presents(date) {
		if (previewing()) return true;
		if (!season(date)) return false;
		return within(md(date || new Date()), cfg('cat_presents_from'), cfg('cat_tree_to'));
	}

	/* ---- the art ---- */

	var BULB = ['#FFE38A', '#FF6B6B', '#7FD4FF', '#FFC24A', '#A6F28C'];
	var CX = 60;
	/* apex, hem, half width, scallops, scallop depth */
	var TIERS = [[11, 40, 19, 4, 3.4], [24, 63, 30, 5, 3.8], [42, 87, 41, 6, 4.2], [61, 111, 53, 8, 4.6]];
	var BAUBLES = [[51, 56, '#E04848'], [73, 52, '#3E8EDB'], [38, 80, '#F2C14E'], [68, 78, '#E04848'],
		[86, 84, '#C9D3DA'], [52, 101, '#3E8EDB'], [24, 104, '#E04848'], [96, 104, '#F2C14E'],
		[65, 33, '#F2C14E'], [77, 99, '#C9D3DA']];
	/* string lights: tier, how far down it, bulbs */
	var SWAGS = [[1, 0.62, 5], [2, 0.6, 7], [3, 0.6, 9]];

	function f(n) { return String(Math.round(n * 10) / 10); }

	function tierPath(a, b, hw, n, dip) {
		var mid = f(a + (b - a) * 0.55);
		var d = 'M' + CX + ',' + f(a) + ' Q' + f(CX + hw * 0.42) + ',' + mid + ' ' + f(CX + hw) + ',' + f(b);
		var step = 2 * hw / n;
		for (var i = 0; i < n; i++) {
			var x0 = CX + hw - i * step, x1 = x0 - step;
			d += ' Q' + f((x0 + x1) / 2) + ',' + f(b + dip) + ' ' + f(x1) + ',' + f(b);
		}
		return d + ' Q' + f(CX - hw * 0.42) + ',' + mid + ' ' + CX + ',' + f(a) + ' Z';
	}
	/* the shaded right half of a tier, for depth */
	function shadePath(a, b, hw) {
		return 'M' + CX + ',' + f(a + 2) + ' Q' + f(CX + hw * 0.42) + ',' + f(a + (b - a) * 0.55) + ' ' +
			f(CX + hw - 1) + ',' + f(b - 0.5) + ' L' + CX + ',' + f(b + 1) + ' Z';
	}

	function treeArt(night) {
		var s = '<svg viewBox="0 0 120 130" style="width:100%;height:auto;display:block"><defs>', i;
		for (i = 0; i < BULB.length; i++) {
			s += '<radialGradient id="xmGlow' + i + '"><stop offset="0" stop-color="' + BULB[i] +
				'" stop-opacity="' + (night ? 0.95 : 0.75) + '"/><stop offset="1" stop-color="' + BULB[i] +
				'" stop-opacity="0"/></radialGradient>';
		}
		s += '<radialGradient id="xmStarGlow"><stop offset="0" stop-color="#FFE38A" stop-opacity="' +
			(night ? 0.8 : 0.55) + '"/><stop offset="1" stop-color="#FFE38A" stop-opacity="0"/></radialGradient></defs>';

		/* a red bucket with a gold band, and a bit of trunk */
		s += '<path d="M55,106 H65 V114 H55 Z" fill="#7A4E31" stroke="#5A3820" stroke-width="1.2"/>' +
			'<path d="M45,112 H75 L71.5,127 H48.5 Z" fill="#C2453B" stroke="#8E2C25" stroke-width="1.6"/>' +
			'<path d="M46.5,117.5 H73.5 L73,120 H47 Z" fill="#F2C14E"/>';

		/* tiers, bottom first so each hem lies over the one below */
		var leaf = night ? ['#285C34', '#1F4A2A', '#173A21'] : ['#2F7A42', '#266437', '#1E4F2B'];
		for (i = TIERS.length - 1; i >= 0; i--) {
			var T = TIERS[i];
			s += '<path d="' + tierPath(T[0], T[1], T[2], T[3], T[4]) + '" fill="' + leaf[0] + '" stroke="' +
				leaf[2] + '" stroke-width="1.3" stroke-linejoin="round"/>' +
				'<path d="' + shadePath(T[0], T[1], T[2]) + '" fill="' + leaf[1] + '" opacity="0.85"/>';
		}

		for (i = 0; i < BAUBLES.length; i++) {
			var B = BAUBLES[i];
			s += '<circle cx="' + B[0] + '" cy="' + B[1] + '" r="4.2" fill="' + B[2] +
				'" stroke="rgba(0,0,0,0.25)" stroke-width="0.6"/><circle cx="' + f(B[0] - 1.4) + '" cy="' +
				f(B[1] - 1.5) + '" r="1.3" fill="#fff" opacity="0.7"/>';
		}

		/* the wires, then the bulbs in three groups that twinkle out of step */
		var n = 0, groups = ['', '', ''];
		for (i = 0; i < SWAGS.length; i++) {
			var W = TIERS[SWAGS[i][0]];
			var yL = W[0] + (W[1] - W[0]) * SWAGS[i][1], yR = yL - 5;
			var xL = CX - W[2] * (yL - W[0]) / (W[1] - W[0]) + 2;
			var xR = CX + W[2] * (yR - W[0]) / (W[1] - W[0]) - 2;
			var qx = (xL + xR) / 2, qy = (yL + yR) / 2 + 7;
			s += '<path d="M' + f(xL) + ',' + f(yL) + ' Q' + f(qx) + ',' + f(qy) + ' ' + f(xR) + ',' + f(yR) +
				'" fill="none" stroke="#14301C" stroke-width="0.6" opacity="0.8"/>';
			for (var k = 0; k < SWAGS[i][2]; k++) {
				var u = (k + 0.5) / SWAGS[i][2], v = 1 - u;
				var x = v * v * xL + 2 * u * v * qx + u * u * xR;
				var y = v * v * yL + 2 * u * v * qy + u * u * yR;
				var c = n % BULB.length;
				groups[n % 3] += '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="6.2" fill="url(#xmGlow' + c + ')"/>' +
					'<circle cx="' + f(x) + '" cy="' + f(y) + '" r="2.2" fill="' + BULB[c] + '"/>';
				n++;
			}
		}
		for (i = 0; i < 3; i++) s += '<g class="xm_lights">' + groups[i] + '</g>';

		s += '<circle cx="60" cy="10" r="14" fill="url(#xmStarGlow)"/>' +
			'<path d="M60,1 L63.1,7.8 L70.4,8.5 L64.9,13.3 L66.5,20.6 L60,16.8 L53.5,20.6 L55.1,13.3 ' +
			'L49.6,8.5 L56.9,7.8 Z" fill="#FFD75E" stroke="#E0A92A" stroke-width="1"/>';
		return s + '</svg>';
	}

	/* ---- the nodes ---- */

	function node(z) {
		var d = document.createElement('div');
		d.style.position = 'absolute';
		d.style.opacity = '0';
		d.style.zIndex = String(z);
		d.style.transition = 'opacity 0.6s';
		d.style.pointerEvents = 'none';
		box.appendChild(d);
		return d;
	}

	function place() {
		var px = Rig.stagePx();
		if (!px || !px.w || !px.h) return;
		if (treeNode) {
			var h = TREE_W / 100 * px.w * TREE_AR;
			treeNode.style.left = '1%';
			treeNode.style.width = TREE_W + '%';
			treeNode.style.top = ((FLOOR / 100 * px.h - h * TREE_FOOT) / px.h * 100).toFixed(2) + '%';
		}
		if (giftsNode) {
			var gh = GIFTS_W / 100 * px.w * GIFTS_AR;
			giftsNode.style.left = '3%';
			giftsNode.style.width = GIFTS_W + '%';
			giftsNode.style.top = ((99 / 100 * px.h - gh) / px.h * 100).toFixed(2) + '%';
		}
	}

	function showNode(n, on) { if (n) n.style.opacity = on && !aside ? '1' : '0'; }

	/* ---- the lights ---- */

	function running() {
		return shown.tree && !quiet && !broken && !(typeof document !== 'undefined' && document.hidden);
	}

	function twinkle() {
		timer = null;
		try {
			var t = Date.now() / 1000;
			for (var i = 0; i < lights.length; i++) {
				var o = running() ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI / 2.4 + i * 2.1)) : 1;
				lights[i].setAttribute('opacity', o.toFixed(2));
			}
		} catch (e) {
			broken = true;                     /* lit and still beats a fault every 250 ms */
			if (typeof Guard !== 'undefined') Guard.fault('decor', e);
			return;
		}
		if (running()) timer = setTimeout(twinkle, 250);
	}

	function lightsOn() {
		if (timer) { clearTimeout(timer); timer = null; }
		twinkle();                             /* sets them still and lit when not running */
	}

	/* ---- stepping aside for a scene's backdrop ---- */

	function overlaps(a, b) {
		return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
	}

	function check() {
		if (!treeNode || !shown.tree) { aside = false; return; }
		var mine = treeNode.getBoundingClientRect();
		var rects = Props.backRects ? Props.backRects() : [];
		var want = false;
		for (var i = 0; i < rects.length && !want; i++) {
			var r = rects[i];
			var flat = (r.bottom - r.top) < (r.right - r.left) / 3;
			if (!flat && overlaps(mine, r)) want = true;
		}
		if (want === aside) return;
		aside = want;
		showNode(treeNode, shown.tree);
		showNode(giftsNode, shown.gifts);
	}

	/* ---- what the cat layer calls ---- */

	function init() {
		box = byId('cat_props_back');
		if (!box) return;
		if (Props.watch) Props.watch(function () {
			try { check(); } catch (e) { if (typeof Guard !== 'undefined') Guard.fault('decor-aside', e); }
		});
		on(document, 'visibilitychange', function () { if (shown.tree) lightsOn(); });
		on(window, 'resize', function () { place(); });
	}

	/* every minute, and when the weather (day or night) changes */
	function update(date, night, isQuiet) {
		if (!box) return;
		date = date || new Date();
		var up = season(date), gifts = up && presents(date);
		night = !!night;

		var root = document.documentElement;
		var has = (' ' + root.className + ' ').indexOf(' ' + CLASS + ' ') !== -1;
		if (up && !has) root.className = (root.className ? root.className + ' ' : '') + CLASS;
		if (!up && has) root.className = (' ' + root.className + ' ').replace(' ' + CLASS + ' ', ' ').replace(/^\s+|\s+$/g, '');

		if (up && (!treeNode || shown.night !== night)) {
			if (!treeNode) treeNode = node(0);
			treeNode.innerHTML = treeArt(night);
			var g = treeNode.getElementsByTagName('g'), list = [];
			for (var i = 0; i < g.length; i++) if (g[i].getAttribute('class') === 'xm_lights') list.push(g[i]);
			lights = list;
			shown.night = night;
		}
		if (gifts && !giftsNode) {
			giftsNode = node(1);
			giftsNode.innerHTML = Props.art ? Props.art('gifts').replace('<svg ', '<svg style="width:100%;height:auto;display:block" ') : '';
		}
		shown.tree = up;
		shown.gifts = gifts;
		quiet = !!isQuiet;
		place();
		check();
		showNode(treeNode, up);
		showNode(giftsNode, gifts);
		lightsOn();
	}

	/* The test menu: the room as it will be, for ten minutes. */
	function preview(date, night, isQuiet) {
		previewUntil = previewing() ? 0 : Date.now() + PREVIEW_MS;
		update(date, night, isQuiet);
		return previewing();
	}

	return {
		init: init,
		update: update,
		season: season,
		presents: presents,
		preview: preview,
		previewing: previewing,
		/* what scenes may ask before bringing their own: 'tree', 'presents' */
		has: function (what) {
			if (what === 'tree') return shown.tree;
			if (what === 'presents') return shown.gifts;
			return false;
		},
		status: function () {
			return { tree: shown.tree, presents: shown.gifts, night: shown.night, aside: aside,
				twinkling: !!timer, preview: previewing() };
		},
		art: treeArt
	};
})();
