/* check-decor.js - the Christmas tree in Lili's room.
 *
 *   node tools/check-decor.js
 *
 * Loads the REAL src/cat/decor.js on a small fake DOM, and the real beats.js
 * and scenes.js for the New Year scene, so the answers are the app's own:
 *   - the calendar: up from cat_tree_from to cat_tree_to across New Year,
 *     presents from cat_presents_from, nothing when the dates are blank
 *   - where it stands: under the forecast, its foot on her floor
 *   - the lights: a slow timer that stops in the quiet hours and while hidden
 *   - stepping aside for a scene's own backdrop, but not for snow on the floor
 *   - the <html> class that turns her hat and scarf into the Christmas ones
 *   - the New Year scene leaving its own tree and presents out when the room
 *     already has them                                                        */

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var ROOT = path.join(__dirname, '..');
var read = function (p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); };

var pass = 0, fail = 0;
function check(name, cond, detail) {
	console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (detail ? '   ' + detail : ''));
	if (cond) pass++; else fail++;
}

/* the config the app runs with, taken from the app, not retyped */
var config = read('src/informer.base.html').split('\n')
	.filter(function (l) { return /^var [a-z_]+ *=/.test(l); }).join('\n');

/* ---------------------------------------------------------------- fake DOM */
var STAGE = { w: 360, h: 640 };
var timers = {}, timerSeq = 0, listeners = {}, faults = [];
var backRects = [];

function el(tag) {
	var e = {
		tag: tag, style: {}, children: [], attrs: {}, _html: '', groups: [],
		appendChild: function (c) { this.children.push(c); c.parentNode = this; return c; },
		setAttribute: function (k, v) { this.attrs[k] = String(v); },
		getAttribute: function (k) { return this.attrs.hasOwnProperty(k) ? this.attrs[k] : null; },
		getElementsByTagName: function (t) { return t === 'g' ? this.groups : []; },
		getBoundingClientRect: function () {
			var l = parseFloat(this.style.left) / 100 * STAGE.w, t = parseFloat(this.style.top) / 100 * STAGE.h;
			var w = parseFloat(this.style.width) / 100 * STAGE.w;
			var h = w * (this.ar || 1);
			return { left: l, top: t, right: l + w, bottom: t + h };
		}
	};
	Object.defineProperty(e, 'innerHTML', {
		get: function () { return this._html; },
		set: function (v) {
			this._html = v;
			var m = v.match(/viewBox="0 0 (\d+) (\d+)"/);
			this.ar = m ? +m[2] / +m[1] : 1;
			/* the <g>s that matter here are the light groups */
			this.groups = [];
			var re = /<g class="([^"]*)"/g, g;
			while ((g = re.exec(v))) { var x = el('g'); x.attrs['class'] = g[1]; this.groups.push(x); }
		}
	});
	return e;
}

var box = el('div');
var sandbox = {
	console: console, Math: Math, Date: Date, String: String,
	document: {
		hidden: false,
		documentElement: { className: '' },
		createElement: el
	},
	byId: function (id) { return id === 'cat_props_back' ? box : null; },
	on: function (target, ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
	setTimeout: function (fn) { var id = ++timerSeq; timers[id] = fn; return id; },
	clearTimeout: function (id) { delete timers[id]; },
	Rig: { stagePx: function () { return STAGE; } },
	Guard: { fault: function (what, e) { faults.push(what + ': ' + (e && e.message)); } },
	Props: {
		_w: [],
		watch: function (fn) { this._w.push(fn); },
		backRects: function () { return backRects; },
		art: function (n) { return n === 'gifts' ? '<svg viewBox="0 0 130 70"><path d="M0,0"/></svg>' : ''; }
	}
};
sandbox.window = sandbox;
var ctx = vm.createContext(sandbox);
vm.runInContext(config, ctx, { filename: 'config' });
vm.runInContext(read('src/cat/decor.js'), ctx, { filename: 'decor.js' });
var D = sandbox.Decor;
D.init();

function day(m, d) { return new Date(2026 + (m < 6 ? 1 : 0), m - 1, d, 12, 0); }
function tickLights() { var ids = Object.keys(timers); ids.forEach(function (id) { var f = timers[id]; delete timers[id]; f(); }); }
function tree() { return box.children[0]; }
function gifts() { return box.children[1]; }
function cls() { return sandbox.document.documentElement.className; }

console.log('\n' + '='.repeat(70));
console.log('DECOR - the Christmas tree');
console.log('='.repeat(70));

/* ------------------------------------------------------------------ calendar */
console.log('\nthe calendar (' + sandbox.cat_tree_from + ' .. ' + sandbox.cat_tree_to +
	', presents from ' + sandbox.cat_presents_from + ')');
[
	[day(12, 10), false, false], [day(12, 11), true, false], [day(12, 24), true, false],
	[day(12, 25), true, true], [day(12, 31), true, true], [day(1, 1), true, true],
	[day(1, 8), true, true], [day(1, 9), false, false], [day(7, 1), false, false], [day(11, 7), false, false]
].forEach(function (row) {
	var d = row[0], name = (d.getMonth() + 1) + '/' + d.getDate();
	check(name + ': tree ' + (row[1] ? 'up' : 'down') + (row[2] ? ', presents' : ''),
		D.season(d) === row[1] && D.presents(d) === row[2],
		'season ' + D.season(d) + ', presents ' + D.presents(d));
});

/* blank dates mean no tree at all, and a window that does not wrap works too */
var saved = [sandbox.cat_tree_from, sandbox.cat_tree_to, sandbox.cat_presents_from];
sandbox.cat_tree_from = '';
check('cat_tree_from blank: never', !D.season(day(12, 20)) && !D.presents(day(12, 26)));
sandbox.cat_tree_from = '12-01'; sandbox.cat_tree_to = '12-31';
check('a window inside one year', D.season(day(12, 1)) && D.season(day(12, 31)) && !D.season(day(1, 1)) && !D.season(day(11, 30)));
sandbox.cat_tree_from = saved[0]; sandbox.cat_tree_to = saved[1]; sandbox.cat_presents_from = '';
check('cat_presents_from blank: a tree with no presents', D.season(day(12, 28)) && !D.presents(day(12, 28)));
sandbox.cat_presents_from = saved[2];

/* -------------------------------------------------------- out of season */
console.log('\nout of season');
D.update(day(11, 30), false, false);
check('no tree in November', !D.has('tree') && (!tree() || tree().style.opacity === '0'));
check('no Christmas class on <html>', cls().indexOf('lili-xmas') === -1, '"' + cls() + '"');
check('no light timer', Object.keys(timers).length === 0);

/* ---------------------------------------------------------- up in December */
console.log('\n11 December');
D.update(day(12, 11), false, false);
var t = tree();
check('the tree is up and showing', D.has('tree') && t && t.style.opacity === '1');
check('<html> has lili-xmas (Santa hat, Christmas scarf)', cls().indexOf('lili-xmas') !== -1, '"' + cls() + '"');
check('no presents before Christmas', !D.has('presents') && (!gifts() || gifts().style.opacity === '0'));
var r = t.getBoundingClientRect();
check('it stays under the forecast: top below 76% of the screen', r.top / STAGE.h > 0.76, (r.top / STAGE.h * 100).toFixed(1) + '%');
check('its foot is on her floor (98.6%)', Math.abs((r.top + (r.bottom - r.top) * 127 / 130) / STAGE.h * 100 - 98.6) < 0.05,
	((r.top + (r.bottom - r.top) * 127 / 130) / STAGE.h * 100).toFixed(2) + '%');
check('it keeps to the left: right edge under 40% of the width', r.right / STAGE.w < 0.4, (r.right / STAGE.w * 100).toFixed(1) + '%');
check('behind the scene props (z 0, below theirs)', t.style.zIndex === '0');
var lightGroups = t.groups.filter(function (g) { return g.attrs['class'] === 'xm_lights'; });
check('three groups of lights', lightGroups.length === 3);
var bulbs = (t.innerHTML.match(/r="2\.2"/g) || []).length;
check('21 bulbs on three strings', bulbs === 21, bulbs + ' bulbs');

/* ------------------------------------------------------------------- lights */
console.log('\nthe lights');
check('they twinkle (a timer is set)', D.status().twinkling && Object.keys(timers).length === 1);
tickLights();
var ops = lightGroups.map(function (g) { return +g.attrs.opacity; });
check('each group at its own brightness, all within 0.45..1',
	ops.every(function (o) { return o >= 0.45 && o <= 1; }) && !(ops[0] === ops[1] && ops[1] === ops[2]), ops.join(', '));
check('and the timer goes round again', Object.keys(timers).length === 1);

D.update(day(12, 11), true, true);             /* asleep, at night: the tree is redrawn */
tickLights();
var nightGroups = tree().groups.filter(function (g) { return g.attrs['class'] === 'xm_lights'; });
check('asleep: lit and still, no timer', !D.status().twinkling && Object.keys(timers).length === 0 &&
	nightGroups.length === 3 && nightGroups.every(function (g) { return +g.attrs.opacity === 1; }),
	nightGroups.map(function (g) { return g.attrs.opacity; }).join(', '));
check('asleep: the tree stays up', D.has('tree') && tree().style.opacity === '1');

D.update(day(12, 11), false, false);
check('awake again: twinkling', D.status().twinkling);
sandbox.document.hidden = true;
(listeners.visibilitychange || []).forEach(function (f) { f(); });
tickLights();
check('hidden: no timer', Object.keys(timers).length === 0);
sandbox.document.hidden = false;
(listeners.visibilitychange || []).forEach(function (f) { f(); });
check('shown again: twinkling', Object.keys(timers).length === 1);

/* ------------------------------------------------------------------- night */
console.log('\nnight');
var dayArt = tree().innerHTML;
D.update(day(12, 11), true, false);
check('after sunset the tree is redrawn darker', tree().innerHTML !== dayArt && tree().innerHTML.indexOf('#285C34') !== -1);
check('and still has its three light groups', tree().groups.filter(function (g) { return g.attrs['class'] === 'xm_lights'; }).length === 3);
D.update(day(12, 11), false, false);

/* ----------------------------------------------------------- stepping aside */
console.log('\na scene\'s own backdrop');
function propsChanged() { sandbox.Props._w.forEach(function (f) { f(); }); }
var tr = tree().getBoundingClientRect();
backRects = [{ left: 18, top: 416, right: 97, bottom: 512 }];          /* a window, over the star */
propsChanged();
check('a window over it: the tree steps aside', D.status().aside && tree().style.opacity === '0');
backRects = [];
propsChanged();
check('the scene ends (Props cleared): back again', !D.status().aside && tree().style.opacity === '1');
backRects = [{ left: 0, top: 600, right: 360, bottom: 640 }];           /* snow on the floor */
propsChanged();
check('snow on the floor in front of it: it stays', !D.status().aside && tree().style.opacity === '1');
backRects = [{ left: 200, top: 300, right: 340, bottom: 450 }];         /* elsewhere */
propsChanged();
check('a backdrop somewhere else: it stays', !D.status().aside);
backRects = [];
propsChanged();

/* ---------------------------------------------------------------- presents */
console.log('\nChristmas morning');
D.update(day(12, 25), false, false);
check('presents under the tree', D.has('presents') && gifts() && gifts().style.opacity === '1');
check('in front of the tree (z 1)', gifts().style.zIndex === '1');
var gr = gifts().getBoundingClientRect();
check('on the floor, under the tree', gr.bottom / STAGE.h > 0.98 && gr.left < tr.right && gr.right > tr.left,
	(gr.top / STAGE.h * 100).toFixed(1) + '..' + (gr.bottom / STAGE.h * 100).toFixed(1) + '%');

/* -------------------------------------------------------------- it comes down */
console.log('\n9 January');
D.update(day(1, 9), false, false);
check('the tree is down', !D.has('tree') && tree().style.opacity === '0');
check('and the presents', !D.has('presents') && gifts().style.opacity === '0');
check('her hat and scarf are her own again (class gone)', cls().indexOf('lili-xmas') === -1, '"' + cls() + '"');
tickLights();
check('no timer left behind', Object.keys(timers).length === 0);

/* ----------------------------------------------------------------- preview */
console.log('\nthe test menu preview');
check('preview() in July puts it all up', D.preview(day(7, 1), false, false) === true &&
	D.has('tree') && D.has('presents') && cls().indexOf('lili-xmas') !== -1);
check('pressed again, it ends', D.preview(day(7, 1), false, false) === false && !D.has('tree'));
check('no faults reported', faults.length === 0, faults.join('; '));

/* ------------------------------------------------- the New Year scene ------
 * Real beats.js and scenes.js; everything they call is a stub that answers 0,
 * and Props.put records what the scene would put on the stage.              */
console.log('\nthe New Year scene and the room');
var put = [];
function any() {
	return new Proxy(function () { return 0; }, {
		get: function (t, k) { return k === 'then' ? undefined : any(); },
		apply: function () { return 0; }
	});
}
var room = { tree: false, presents: false };
var sb2 = {
	console: console, Math: Math, Date: Date,
	setTimeout: function () { return 0; }, clearTimeout: function () {},
	Rig: any(), Anim: any(), Actions: any(), Alive: any(), Wardrobe: any(), Guard: any(),
	inClockWindow: function () { return true; },
	Props: { put: function (art) { put.push(art); return 'p' + put.length; } },
	Decor: { has: function (k) { return !!room[k]; } }
};
sb2.window = sb2;
var ctx2 = vm.createContext(sb2);
vm.runInContext(config, ctx2, { filename: 'config' });
['src/cat/beats.js', 'src/cat/scenes.js'].forEach(function (m) { vm.runInContext(read(m), ctx2, { filename: m }); });
var ny = sb2.Scenes.find('newyear');
function arts(tree, presents) {
	room.tree = tree; room.presents = presents; put = [];
	sb2.Beats.play(ny.beats, null, { live: !!ny.live });
	return put.join(', ');
}
var a0 = arts(false, false);
check('before 11 December it brings its own tree and presents',
	a0.indexOf('tree') !== -1 && a0.indexOf('gifts') !== -1, a0);
var a1 = arts(true, false);
check('with the room tree up, no second tree', a1.indexOf('tree') === -1 && a1.indexOf('gifts') !== -1, a1);
var a2 = arts(true, true);
check('from Christmas, no second tree and no second pile of presents',
	a2.indexOf('tree') === -1 && a2.indexOf('gifts') === -1 && a2.indexOf('teaTable') !== -1, a2);

console.log('\n' + '='.repeat(70));
console.log(pass + ' passed, ' + fail + ' failed');
console.log('='.repeat(70) + '\n');
process.exit(fail ? 1 : 0);
