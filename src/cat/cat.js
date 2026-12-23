/* cat.js - the cat as the rest of the page sees it: init, disable, and a
 * scheduler that keeps her doing something.
 *
 * The scheduler here is deliberately simple - a weighted pick with a recency
 * penalty. The full director (episode pacing, takeover, mood weighting) is
 * phase 5; this is enough to prove the engine and to watch her live on the
 * phone for an hour.                                                           */

var Cat = (function () {
	var alive = false;
	var wx = null;                    /* latest weather payload, or null */
	var recent = [];                  /* last few action names */
	var nextTimer = null;
	var quiet = false;

	var floorY = 0;
	var lastHitX = -999;
	var mode = null;                  /* 'forecast' | 'test' */

	/* ---------------- placement ---------------- */

	function layout() {
		Rig.measure();
		floorY = 100 - Rig.size.h + 0.6;        /* a hair of overhang, so she stands ON the edge */
		Rig.at(Rig.get('world', 'x') || 60, floorY);
		placeHit(true);
		/* paint the placement now rather than on the first animation frame, so
		 * she never flashes at the top-left corner while the page settles      */
		Rig.flush(true);
		Alive.settle();
	}

	function placeHit(force) {
		var hit = byId('cat_hit');
		if (!hit) return;
		var x = Rig.get('world', 'x');
		if (!force && Math.abs(x - lastHitX) < 0.6) return;
		lastHitX = x;
		hit.style.left = (x + Rig.size.w * 0.08) + '%';
		hit.style.top = (floorY + Rig.size.h * 0.1) + '%';
		hit.style.width = (Rig.size.w * 0.84) + '%';
		hit.style.height = (Rig.size.h * 0.9) + '%';
	}

	/* The weather AS IT IS NOW, not as it was when the payload arrived.
	 *
	 * `isNight` is baked in at the moment the payload is derived, and a payload
	 * can sit unchanged for hours - a whole day if the API is down. So sunset
	 * passed and nothing noticed: she kept her cap and sunglasses on into the
	 * dark, and then wore them to bed. Recomputing it from the sunrise and sunset
	 * the payload already carries costs nothing, and means the outfit follows the
	 * sky rather than the network.                                             */
	/* The room's tree (decor.js): up or down by the date, darker after sunset,
	 * its lights still while she sleeps. Every minute, on new weather, and when
	 * she goes to sleep or wakes.                                            */
	function room(date) {
		if (typeof Decor === 'undefined') return;
		date = date || new Date();
		var w = wxNow(date);
		Guard.run('decor', function () { Decor.update(date, !!(w && w.isNight), quiet); });
	}

	function wxNow(date) {
		if (!wx) return null;
		if (typeof wx.sunriseMin !== 'number' || typeof wx.sunsetMin !== 'number') return wx;
		var m = date.getHours() * 60 + date.getMinutes();
		var night = (m < wx.sunriseMin || m > wx.sunsetMin);
		if (night === !!wx.isNight) return wx;
		var v = {}, k;
		for (k in wx) if (wx.hasOwnProperty(k)) v[k] = wx[k];
		v.isNight = night;
		return v;
	}

	/* Called every minute, on waking, and after every animation. Wardrobe.set()
	 * skips the slots that are already right, so this is free when nothing has
	 * changed - which is almost always.                                       */
	function dress(date) {
		/* Re-assert the wardrobe first, and unconditionally: a fade cancelled by
		 * Anim.clear() has to be repaired whether she is asleep, mid-animation or
		 * neither. Everything below decides what she SHOULD wear; this makes sure
		 * she is actually wearing what the wardrobe thinks she is. */
		Guard.run('wardrobe-sync', Wardrobe.sync);

		/* while the room's tree is up, every outfit has her (Santa) hat and
		 * (Christmas) scarf in it - see festiveOf() in wardrobe.js */
		if (typeof Decor !== 'undefined') Wardrobe.festive(Decor.season(date || new Date()));

		if (quiet) return;                    /* asleep: she wears nothing */

		/* NOT DURING AN ANIMATION.
		 *
		 * This runs on every minute tick, and a scene dresses her on purpose - the
		 * ice cream scene puts her in a cap and sunglasses and then hands her a
		 * cone. The tick was overruling it mid-scene: at nineteen degrees the
		 * weather outfit includes a soda, so a soda appeared in her other paw
		 * while she was holding the ice cream. Reported from the screen as "she
		 * has an ice cream in one hand and juice in the other".
		 *
		 * The wardrobe is re-applied when the animation finishes anyway, so
		 * nothing is lost by waiting.                                          */
		if (Episodes.running()) return;

		/* A sky preview from the test menu (SKY) dresses her for the rain or the
		 * snow it shows, so the umbrella can be seen catching it. Only the
		 * outfit, and through the wardrobe's own call; the preview ends by itself
		 * and the next tick puts her back in what the real weather calls for. */
		var pv = (typeof Sky !== 'undefined' && Sky.previewing) ? Sky.previewing() : null;
		if (pv && pv.precip !== 'none') { Wardrobe.set(pv.precip === 'snow' ? 'snow' : 'rain'); return; }

		Wardrobe.forWeather(wxNow(date || new Date()));
	}

	/* ---------------- her umbrella, for the sky's rain ----------------
	 *
	 * The sky (core/sky.js) draws rain over the whole screen and stops it on her
	 * umbrella - but core never looks at the cat, so it asks through this hook
	 * (Sky.shelter), several times a second while something falls. Cheap when
	 * she is not holding the umbrella; one getScreenCTM when she is.
	 *
	 * The canopy in wUmbrella's own coordinates (cat.svg) is a dome on a rim:
	 * near enough half an ellipse, rx 40 and ry 36, standing on y = -52. The
	 * screen CTM carries everything between - paw, torso, spine, her world
	 * transform, a turn or a hop - so the outline follows her.
	 *
	 * The floor is where her feet rest when she stands at her place: the
	 * bottom of the feet in the artwork (y 247 of 262), measured from the
	 * layout's own numbers, not read from the DOM.                          */
	var FEET = 247 / 262;
	var umbrellaEl = null;

	function shelter() {
		if (!alive) return null;
		var box = Rig.stagePx();
		var out = { outline: null, floor: (floorY + Rig.size.h * FEET) / 100 * box.h };
		if (quiet || Wardrobe.wearing('hand') !== 'wUmbrella') return out;
		if (!(Rig.get('wUmbrella', 'o') > 0.5) || Rig.get('catRoot', 'o') === 0) return out;
		umbrellaEl = umbrellaEl || byId('wUmbrella');
		if (!umbrellaEl || !umbrellaEl.getScreenCTM) return out;
		var m = umbrellaEl.getScreenCTM();
		if (!m) return out;
		var pts = [];
		for (var i = 0; i <= 20; i++) {
			var ux = -40 + 4 * i;
			var uy = -52 - 36 * Math.sqrt(Math.max(0, 1 - (ux / 40) * (ux / 40)));
			pts.push([m.a * ux + m.c * uy + m.e, m.b * ux + m.d * uy + m.f]);
		}
		out.outline = pts;
		return out;
	}

	/* ---------------- the alive layer ---------------- */

	/* Alive writes only the procedural channel, so unlike v1's ambient() this
	 * keeps running THROUGH a scene: she blinks, sways and her tail trails while
	 * an episode drives her body. That was the main reason the episodes looked
	 * dead - in v1 this layer was switched off during exactly them.            */
	function ambient(clock, dt) {
		Alive.step(dt);
		placeHit(false);
	}

	/* ---------------- weighted pick ---------------- */

	var POOL = [
		{ n: 'blink',        w: 6,  f: function () { return Actions.blink(); } },
		{ n: 'slowBlink',    w: 3,  f: function () { return Actions.slowBlink(); } },
		{ n: 'earTwitch',    w: 5,  f: function () { return Actions.earTwitch(); } },
		{ n: 'tailFlick',    w: 5,  f: function () { return Actions.tailFlick(); } },
		{ n: 'whiskers',     w: 3,  f: function () { return Actions.whiskerTwitch(); } },
		{ n: 'lookAround',   w: 4,  f: function () { return Actions.lookAround(); } },
		{ n: 'headTilt',     w: 4,  f: function () { return Actions.headTilt(); } },
		{ n: 'yawn',         w: 3,  f: function () { return Actions.yawn(); } },
		{ n: 'stretch',      w: 3,  f: function () { return Actions.stretch(); } },
		{ n: 'groom',        w: 4,  f: function () { return Actions.groom(); } },
		{ n: 'knead',        w: 2,  f: function () { return Actions.knead(); } },
		{ n: 'shakeOff',     w: 2,  f: function () { return Actions.shakeOff(); } },
		{ n: 'sneeze',       w: 1,  f: function () { return Actions.sneeze(); } },
		{ n: 'hop',          w: 2,  f: function () { return Actions.hop(); } },
		{ n: 'sit',          w: 3,  f: function () { return Actions.sit(); } },
		{ n: 'stand',        w: 2,  f: function () { return Actions.stand(); } },
		{ n: 'wander',       w: 6,  f: function () { return wander(); } }
	];

	function wander() {
		var span = 100 - Rig.size.w;
		return Actions.waddle(Math.round(Math.random() * span));
	}

	/* Weather nudges the weights. The full mapping is phase 6; these are the
	 * ones that come straight out of the payload with no new artwork.          */
	function weight(item) {
		var w = item.w;
		if (recent.indexOf(item.n) !== -1) return 0;
		if (!wx) return w;

		/* same Belarus scale as the wardrobe */
		var cold = wx.temp !== null && wx.temp < -6;
		var hot = wx.temp !== null && wx.temp > 22;
		var rain = wx.precip === 'ra' || wx.precip === 'ra_sn';
		var snow = wx.precip === 'sn';

		if (cold && (item.n === 'sit' || item.n === 'knead')) w *= 3;
		if (cold && (item.n === 'wander' || item.n === 'stretch')) w *= 0.4;
		if (hot && (item.n === 'sit' || item.n === 'yawn')) w *= 2.5;
		if (hot && item.n === 'wander') w *= 0.3;
		if (rain && (item.n === 'shakeOff' || item.n === 'groom')) w *= 2.5;
		if (snow && item.n === 'sneeze') w *= 4;
		if (wx.pressureTrend < -3 && (item.n === 'yawn' || item.n === 'slowBlink')) w *= 3;
		if (wx.wind > 10 && item.n === 'earTwitch') w *= 2;
		return w;
	}

	function pick() {
		var total = 0, i, w = [];
		for (i = 0; i < POOL.length; i++) { w[i] = weight(POOL[i]); total += w[i]; }
		if (total <= 0) return POOL[0];
		var r = Math.random() * total;
		for (i = 0; i < POOL.length; i++) {
			r -= w[i];
			if (r <= 0) return POOL[i];
		}
		return POOL[0];
	}

	/* ---------------- the loop ---------------- */

	function schedule(ms) {
		if (nextTimer) clearTimeout(nextTimer);
		nextTimer = setTimeout(beat, ms);
	}

	/* Her whole life is one loop now. Most beats are small - a blink, a stretch,
	 * a wander - and every so often the loop picks a full activity instead. No
	 * takeover, no separate stage: it all happens on the forecast screen.      */
	function beat() {
		if (!alive || !mode) return;
		Guard.run('beat', function () {
			if (quiet) { schedule(60000); return; }
			if (Episodes.running()) { schedule(3000); return; }

			/* Is one of today's animations due?
			 *
			 * The day was written down at midnight, which is the only way to
			 * guarantee that the narrow scenes actually happen - lunch matches for
			 * one hour, and when the next activity was chosen by a dice roll at
			 * the moment it ran, some days it simply never came up.            */
			if (mode === 'forecast' && cat_activities && (Date.now() - bootAt) > 20000) {
				var when = new Date();
				var slot = Plan.due(when);
				if (slot) {
					var id = slot.id;
					var ep = Episodes.find(id);
					/* The plan only knew last night's forecast. If it says sunbathe
					 * and it is raining by now, swap it out and record that.     */
					if (!ep || !ep.cond(wx, when)) id = Episodes.pick(wx, when);
					if (id) { Plan.markDone(slot, id); play(id); return; }
					Plan.skip(slot);
				}
			}

			var item = pick();
			var dur = item.f() || 400;

			recent.push(item.n);
			while (recent.length > 3) recent.shift();

			var gap = 700 + Math.random() * 2600 + (dur > 1500 ? 1400 : 0);
			schedule(dur + gap);
		});
	}

	/* ---------------- activities ---------------- */

	var bootAt = 0;

	/* play one by name - the life loop, the test menu and adb all come here */
	function play(id) {
		if (Episodes.running()) return;
		Episodes.play(id, function () {
			layout();
			/* A scene may have left an ice cream in her hand or a hat on her head;
			 * put her back into what the weather actually calls for. */
			Guard.run('dress', function () { dress(new Date()); });
			Actions.setPosture('STAND');
			Anim.to('IDLE');
			if (mode === 'test') showMenu(true);
			schedule(1800);
		});
		if (mode === 'test') showMenu(false);
	}

	/* ---------------- the back button ---------------- */

	/* Step out of whatever she is doing, one layer at a time.
	 *
	 * There is no chooser to go back to any more, so back unwinds instead: the
	 * settings dialog closes, then the test menu, and once the forecast is all
	 * that is left the press goes to Android so the app can still be closed.
	 *
	 * One press is enough at each layer, and it abandons whatever is running on
	 * the way. An earlier version made a running animation absorb the first
	 * press, which read as a dead button - with a hundred and twenty animations
	 * a day something usually is running.
	 *
	 * Returns true if we handled it.                                          */
	function back() {
		LOG('Cat.back() mode=' + mode + ' alive=' + alive);
		if (!alive) return false;
		if (typeof SettingsUI !== 'undefined' && SettingsUI.isOpen()) {
			Guard.run('back', function () { SettingsUI.show(false); });
			return true;
		}
		if (mode !== 'test') return false;      /* on the forecast: let Android have it */
		Guard.run('back', toForecast);          /* aborts a running animation on the way */
		return true;
	}

	function toForecast() {
		LOG('toForecast() from mode=' + mode);
		if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
		try { Episodes.abort(); } catch (e) {}
		Anim.clear();
		Props.clear();
		Rig.resetAll();
		showMenu(false);
		layout();
		Actions.setPosture('STAND');
		Anim.to('IDLE');
		start('forecast');
	}

	/* ---------------- quiet hours ---------------- */

	function inQuiet(date) { return inClockWindow(date, cat_quiet_from, cat_quiet_to, false); }

	function setQuiet(on) {
		LOG('setQuiet(' + on + ') was=' + quiet);
		if (quiet === on) return;
		quiet = on;
		if (on) {
			Anim.clear();
			Alive.mood('sleepy');
			Actions.sleep();
			/* Let the curl finish, then park the loop AND lower its floor. The
			 * floor is what was missing: without it the first blink of the night
			 * lifted her to ACTIVE and dropped her back to IDLE, so one twitch at
			 * midnight left the loop at 8 fps until morning instead of 2.      */
			/* Nothing is worn in bed. A cap and sunglasses on a sleeping cat is
			 * the one thing nobody would animate on purpose.                  */
			Wardrobe.bare();
			setTimeout(function () {
				if (!quiet) return;
				Alive.asleep(true);
				Anim.base('RESTING');
				Anim.to('RESTING');
			}, 1200);
		} else {
			Alive.asleep(false);
			Anim.base('IDLE');
			Anim.to('IDLE');
			Actions.wake();
			dress(new Date());                /* dressed again for the day */
			schedule(2000);
		}
		room(new Date());
	}

	/* ---------------- touch ---------------- */

	var pressTimer = null;

	function bindTouch() {
		var hit = byId('cat_hit');
		if (!hit || !cat_touch) return;

		function greet(e) {
			if (e && e.stopPropagation) e.stopPropagation();
			Guard.run('touch', function () {
				if (Episodes.running()) Episodes.abort();
				if (quiet) { setQuiet(false); return; }
				Anim.clear();
				Actions.purr();
				popHearts();
			});
		}

		on(hit, 'click', greet);
		on(hit, 'touchstart', function () {
			pressTimer = setTimeout(function () {
				Guard.run('longpress', function () { Anim.clear(); Actions.sleep(); });
			}, 900);
		});
		on(hit, 'touchend', function () { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } });
		on(hit, 'touchmove', function () { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } });
	}

	/* ---------------- modes ---------------- */

	function start(what) {
		LOG('Cat.start(' + what + ')');
		mode = what;
		if (what === 'test') {
			if (!menu) buildTestMenu();
			showMenu(true);
			return;
		}
		/* forecast mode: small cat at the floor, big episodes now and then */
		Actions.stand();
		schedule(2500);
	}

	/* ---------------- hearts, and the test menu ---------------- */

	function popHearts() {
		var b = Rig.bounds();
		for (var i = 0; i < 3; i++) {
			(function (k) {
				var h = Props.put('heart', b.x + b.w * (0.3 + k * 0.18), b.y + b.h * 0.1, b.w * 0.22, 9);
				Anim.tween(h, 'o', 0.95, 300, 'out', k * 140);
				Anim.tween(h, 'y', -Rig.stagePx().h * 0.1, 1500, 'out', k * 140);
				Anim.tween(h, 'x', (k % 2 ? 1 : -1) * 12, 1500, 'io', k * 140);
				Anim.tween(h, 'o', 0, 500, 'io', k * 140 + 1000, function () { Props.drop(h); });
			})(i);
		}
	}

	var menu = null;

	function buildTestMenu() {
		var list = Episodes.list();
		menu = document.createElement('div');
		menu.id = 'cat_menu';

		/* Sleep is not an episode - it is what she does for eleven hours a night -
		 * so it never appeared in this list, and there was no way to look at it
		 * without waiting until eleven at night.                              */
		var html = '<b>EPISODES &mdash; tap to play</b>' +
			'<button class="wide" data-plan="1">TODAY&rsquo;S SCHEDULE</button>' +
			'<button class="wide" data-act="sleep">SLEEP &mdash; quiet hours</button>' +
			'<button class="wide" data-act="wake">WAKE UP</button>' +
			(typeof Decor !== 'undefined' ? '<button class="wide" data-act="xmas">CHRISTMAS ROOM &mdash; tree, presents, Santa hat (10 min)</button>' : '') +
			'<div id="cat_plan_slot"></div>' +
			skyGroup();
		for (var i = 0; i < list.length; i++) {
			html += '<button data-ep="' + list[i].id + '">' + (i + 1) + '. ' + list[i].label +
				'  <span style="color:#7a8a6a">' + Math.round(list[i].dur / 1000) + 's</span></button>';
		}
		menu.innerHTML = html;
		document.body.appendChild(menu);

		on(menu, 'click', function (e) {
			var t = e.target || e.srcElement;
			var id = null, wantPlan = null, act = null, sky = null;
			while (t && t !== menu) {
				if (t.getAttribute) {
					wantPlan = t.getAttribute('data-plan');
					if (wantPlan) break;
					act = t.getAttribute('data-act');
					if (act) break;
					sky = t.getAttribute('data-sky');
					if (sky) break;
					id = t.getAttribute('data-ep');
					if (id) break;
				}
				t = t.parentNode;
			}
			/* stopped here, or the tap that closes the menu would reach the body
			 * handler below and open it again */
			if (e.stopPropagation && (id || wantPlan || act || sky)) e.stopPropagation();
			if (wantPlan) { Guard.run('test-plan', togglePlanView); return; }
			if (sky) {
				/* show the sky: the menu steps aside, a tap anywhere brings it back */
				Guard.run('test-sky', function () {
					if (typeof Sky !== 'undefined') Sky.preview(sky);
					dress(new Date());
					showMenu(false);
				});
				return;
			}
			if (act === 'xmas') {
				/* the room as it will be from 11 December, for ten minutes; tap it
				 * again to end it sooner. A tap anywhere brings the menu back. */
				Guard.run('test-xmas', function () {
					var now = new Date(), w = wxNow(now);
					Decor.preview(now, !!(w && w.isNight), quiet);
					dress(now);
					showMenu(false);
				});
				return;
			}
			if (act) {
				/* the real quiet-hours path, so what you see is what happens at
				 * eleven at night - the curl, the dim screen, the parked loop */
				Guard.run('test-' + act, function () {
					showMenu(false);
					setQuiet(act === 'sleep');
					setTimeout(function () { if (mode === 'test') showMenu(true); }, 4000);
				});
				return;
			}
			if (id) Guard.run('test-play', function () { play(id); });
		});

		/* With the menu stepped aside to show a sky preview, a tap anywhere but
		 * on her brings it back. Not during an episode: that puts the menu back
		 * itself when it ends. Back still leaves the test menu altogether. */
		on(document.body, 'click', function () {
			if (mode !== 'test' || !menu || menu.style.display !== 'none') return;
			if (Episodes.running()) return;
			Guard.run('test-menu-back', function () { showMenu(true); });
		});
	}

	/* ---------------- SKY: the sky block's states, on demand ----------------
	 *
	 * Rain and snow may not happen for the whole of a test week, so the menu can
	 * ask the sky (core/sky.js) for any of them. A preview changes the picture,
	 * not the numbers, adds up (overcast, then rain, then wind 10) and goes back
	 * to the real weather by itself after ten minutes, so a shelf display is never
	 * left showing a sky that is not there. Labels come from Sky itself.      */
	function skyGroup() {
		if (typeof Sky === 'undefined' || !Sky.previews) return '';
		var list = Sky.previews(), html = '<div class="sky_hd" id="cat_sky_hd">' + skyLine() + '</div>';
		html += '<button class="wide" data-sky="' + list[0][0] + '">' + list[0][1].toUpperCase() + '</button>';
		html += '<div class="sky_grid">';
		for (var i = 1; i < list.length; i++) html += '<button data-sky="' + list[i][0] + '">' + list[i][1] + '</button>';
		return html + '</div>';
	}

	/* what the sky is showing, for the menu and the debug overlay */
	function skyLine() {
		if (typeof Sky === 'undefined' || !Sky.status) return 'SKY &mdash; not loaded';
		var s = Sky.status();
		var what = s.cover + (s.precip !== 'none' ? ' + ' + s.precip + ' ' + ['light', 'moderate', 'heavy'][s.level] : '') +
			(s.storm ? ' + storm' : '') + ', wind ' + (Math.round(s.wind * 10) / 10);
		if (!s.preview) return 'SKY &mdash; real weather: ' + what;
		var until = new Date(s.until);
		return 'SKY &mdash; preview: ' + what + '. Real weather again at ' +
			pad(until.getHours()) + ':' + pad(until.getMinutes()) + '. Tap the screen to come back here.';
	}

	/* Today's schedule on the phone itself. The adb dump is fine at a desk with a
	 * cable; this is for standing in front of the shelf wondering what she is
	 * going to do next.                                                        */
	function togglePlanView() {
		var slot = byId('cat_plan_slot');
		if (!slot) return;
		if (slot.innerHTML) { slot.innerHTML = ''; return; }

		var slots = Plan.slots();
		if (!slots.length) { slot.innerHTML = '<div id="cat_plan_view">no plan yet</div>'; return; }

		var names = {}, list = Episodes.list(), i;
		for (i = 0; i < list.length; i++) names[list[i].id] = list[i].label;

		var st = Plan.stats();
		var now = new Date();
		var nowM = now.getHours() * 60 + now.getMinutes();
		var nextSeen = false;

		var html = '<div id="cat_plan_view"><div class="hd">' + st.day + ' &middot; ' +
			st.total + ' animations &middot; ' + st.done + ' done';
		if (st.missed) html += ' &middot; ' + st.missed + ' missed';
		html += '</div>';

		for (i = 0; i < slots.length; i++) {
			var s = slots[i];
			var cls = s.done === 1 ? 'done' : (s.done === 2 ? 'miss' : '');
			if (!cls && !nextSeen && s.m >= nowM) { cls = 'next'; nextSeen = true; }
			html += '<div class="row ' + cls + '"><b>' + Plan.clock(s.m) + '</b><i>' +
				(names[s.sub || s.id] || s.sub || s.id) +
				(s.sub ? ' (instead of ' + (names[s.id] || s.id) + ')' : '') +
				'</i></div>';
		}
		slot.innerHTML = html + '</div>';
	}

	function showMenu(on) {
		LOG('showMenu(' + on + ') built=' + (!!menu) + ' mode=' + mode);
		if (!menu) return;
		menu.style.display = on ? '' : 'none';
		if (on) {
			var hd = byId('cat_sky_hd');
			if (hd) hd.innerHTML = skyLine();
		}
	}

	/* ---------------- debug overlay ---------------- */

	function buildDebug() {
		var d = document.createElement('div');
		d.id = 'cat_debug';
		document.body.appendChild(d);
		setInterval(function () {
			var b = Rig.bounds();
			var stage = byId('cat_stage');
			var ua = navigator.userAgent.match(/Chrome\/[\d.]+/);
			d.innerHTML = [
				'fps ' + Anim.fps() + ' ' + Anim.tier() + (quiet ? ' QUIET' : ''),
				'faults ' + Guard.faults() + (Guard.faults() ? ' ' + Guard.message() : ''),
				'store ' + (Store.persistent() ? 'disk' : 'MEMORY'),
				'wx ' + (wx ? wx.code + ' ' + wx.temp + 'C' : 'none'),
				'wearing ' + (Wardrobe.current() || 'plain'),
				skyDebug(),
				'mode ' + (mode || 'choosing') + '  episode ' + (Episodes.running() || '-'),
				planLine(),
				'next ' + (Plan.upcoming(new Date(), 2).join('  ') || '-'),
				'pos ' + Math.round(b.x) + ',' + Math.round(b.y) + ' floor ' + Math.round(floorY),
				'stage ' + (stage ? stage.offsetWidth + 'x' + stage.offsetHeight : '-'),
				'tail ' + Math.round(Rig.biasOf('tail3', 'rot')) + ' neck ' + Rig.biasOf('neck', 'rot').toFixed(2),
				'host ' + Host.name() + (Host.sdk() ? ' sdk' + Host.sdk() : ''),
				ua ? ua[0] : 'ua?'
			].join('<br>');
		}, 1000);
	}

	/* one line of the sky's state, for the overlay */
	function skyDebug() {
		if (typeof Sky === 'undefined' || !Sky.status) return 'sky -';
		var s = Sky.status();
		return 'sky ' + s.mode + (s.mode === 'run' ? ' ' + s.fps + 'fps' : '') + ' ' + s.cover +
			(s.precip !== 'none' ? ' ' + s.precip + s.level + ' n' + s.drops : '') +
			(s.canopy ? ' umbrella' : '') + (s.preview ? ' PREVIEW ' + s.preview : '') +
			(s.faults ? ' faults ' + s.faults + (s.dead ? ' DEAD' : '') : '');
	}

	/* one line of the day's schedule, for the overlay */
	function planLine() {
		var st = Plan.stats();
		return 'plan ' + (st.day || '-') + ' ' + st.done + '/' + st.total +
			' uniq' + st.unique + (st.missed ? ' miss' + st.missed : '') +
			(st.substituted ? ' sub' + st.substituted : '');
	}

	/* Print today's schedule. Reachable from the test menu and from
	 *   adb shell am start -n com.lili.weather/.MainActivity -e plan 1
	 * which is much easier than squinting at an overlay.                       */
	function dumpPlan() {
		var lines = Plan.lines();
		console.log('=== Lili plan ' + Plan.day() + ' - ' + lines.length + ' animations ===');
		for (var i = 0; i < lines.length; i++) console.log(lines[i]);
		var st = Plan.stats(), ids = [];
		for (var k in st.byId) if (st.byId.hasOwnProperty(k)) ids.push(k + ' x' + st.byId[k]);
		ids.sort();
		console.log('--- ' + st.unique + ' distinct: ' + ids.join(', '));
		return lines;
	}

	/* WARN WHEN THE FORECAST IS WRONG, NOT WHEN IT IS OLD.
	 *
	 * An old file used to mean a wrong screen, so age was the right thing to
	 * warn about. It is not any more: the file holds 48 hours of hourly forecast
	 * and the app reads the entry for the current hour, so a file written
	 * yesterday morning still shows what this hour was forecast to be. Warning
	 * about its age would be crying wolf on a screen that is correct.
	 *
	 * The real failure is running off the end of the hourly list - then the app
	 * falls back to the last observation, which is genuinely stale. That is what
	 * `source: 'stale-fact'` means, and that is when to say so. A few hours of
	 * warning before it happens is worth having too.                          */
	var COVER_WARN = 3;             /* hours of forecast left before saying anything */

	function showStale(now) {
		var el = byId('wx_stale');
		if (!el) return;
		var st = Weather.status();

		if (st.ageMin < 0) { el.style.display = 'none'; return; }

		var dead = st.source === 'stale-fact';
		if (!dead && st.coverH > COVER_WARN) { el.style.display = 'none'; return; }

		/* the words are the forecast's (src/core/i18n.js), in the phone's language */
		var age = st.ageMin >= 60
			? I18n.t('age_hm', Math.floor(st.ageMin / 60), st.ageMin % 60)
			: I18n.t('age_m', st.ageMin);

		el.innerHTML = (dead
				? I18n.t('stale_dead', pad(st.at.getHours()) + ':' + pad(st.at.getMinutes()))
				: I18n.t('stale_ends', st.coverH)) +
			'<br>' + I18n.t('stale_last', age) +
			(st.error ? ' &middot; ' + st.error : '');
		el.style.display = '';
	}

	/* ---------------- lifecycle ---------------- */

	function init() {
		if (!cat_enabled) return;

		Rig.init();
		Plan.init(function () { return Episodes.planLibrary(); });
		Anim.setFps(cat_fps);
		Anim.ambient(ambient);
		layout();
		Props.init();
		if (typeof Decor !== 'undefined') Guard.run('decor-init', Decor.init);
		bindTouch();
		if (cat_debug) buildDebug();

		on(window, 'resize', function () { Guard.run('layout', layout); });

		/* The sky's rain stops on her umbrella. The sky is core and never looks at
		 * her, so it asks this side where the umbrella is (shelter() above). */
		if (typeof Sky !== 'undefined' && Sky.shelter) Sky.shelter(shelter);

		/* `true` = replay: boot.js paints the stored forecast before starting the
		 * cat, so the first payload is normally already gone by the time we get
		 * here. Without this she starts every restart not knowing the weather. */
		Bus.on('weather', function (w) {
			var first = !wx;
			wx = w;
			/* The plan built at boot had no forecast at all. Once the first one
			 * lands, rewrite the rest of the day with it. */
			if (first) Guard.run('plan-first', function () { Plan.rebuildRest(new Date(), w); });
			room(new Date());
			Guard.run('wardrobe', function () { dress(new Date()); });
			Guard.run('alive-weather', function () {
				Alive.wind(w.wind, w.windAngle);
				if (w.isNight) Alive.mood('sleepy');
				else if (w.isThunder || (w.temp !== null && w.temp < -6)) Alive.mood('alert');
				else if (w.precip === 'ra' || w.precip === 'ra_sn') Alive.mood('sad');
				else Alive.mood('calm');
			});
			Guard.run('weather-react', function () {
				if (first) return;
				if (w.isThunder) Actions.startle();
				else if (w.precip === 'ra' || w.precip === 'ra_sn') Actions.earsFlat(true);
				else Actions.earsFlat(false);
				if (w.temp !== null && w.temp < -8) Actions.shiver();
				else if (w.temp !== null && w.temp > 26) Actions.pant();
			});
		}, true);

		/* A forecast that is hours old looks exactly like a fresh one, which is
		 * how "+14 and cloudy" stayed on screen through +19 and raining. The badge
		 * says nothing at all until the data is over STALE_MIN old, so it is an
		 * alarm rather than furniture.                                         */
		Bus.on('minute', function (m) {
			Guard.run('stale', function () { showStale(m.now); });
		});

		Bus.on('minute', function (m) {
			Guard.run('minute', function () { setQuiet(inQuiet(m.date)); });
			room(m.date);
			Guard.run('dress', function () { dress(m.date); });
			/* The 00:00 call is the one that matters: the date rolls over and a
			 * fresh day gets written. The rest are no-ops. */
			Guard.run('plan', function () { Plan.ensure(m.date, wx); });
		});

		on(document, 'visibilitychange', function () {
			if (document.hidden) Anim.to('OFF');
			else if (!quiet) Anim.to('IDLE');
		});

		alive = true;
		bootAt = Date.now();
		Guard.run('plan', function () { Plan.ensure(new Date(), wx); });
		Anim.to('IDLE');
		setQuiet(inQuiet(new Date()));
		room(new Date());

		/* Straight to the forecast. The chooser that used to be here asked a
		 * question with one answer on a shelf, and asked it again on every power
		 * cut; the test menu now lives behind the gear. */
		if (cat_test) start('test');                 /* build-time shortcut for dev */
		else start('forecast');
	}

	function disable() {
		alive = false;
		/* no cat, no umbrella: the rain goes back to reaching the floor */
		try { if (typeof Sky !== 'undefined' && Sky.shelter) Sky.shelter(null); } catch (e) {}
		if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
		try { Episodes.abort(); } catch (e) {}
		try { Anim.clear(); Anim.to('OFF'); } catch (e) {}
		try { Rig.hide(); } catch (e) {}
		var stage = byId('cat_stage');
		if (stage) stage.style.display = 'none';
	}

	/* The test menu is the cat's own overlay, and the settings dialog is the only
	 * way into it now that the chooser is gone. */
	/* Back to the weather, whatever was sitting on top of it.
	 *
	 * The activity is singleTask and the page is never reloaded, so leaving
	 * the app with the episode list or the settings dialog open and then
	 * tapping the icon again brings back that overlay rather than the
	 * forecast. On a shelf display that is never what anybody wants: the
	 * thing is a weather display, and coming back to it should show weather.
	 *
	 * Idempotent - if the forecast is already what is showing, nothing here
	 * disturbs it, so calling it on every resume costs nothing.          */
	function home() {
		LOG('Cat.home() mode=' + mode + ' settingsOpen=' +
			(typeof SettingsUI !== 'undefined' ? SettingsUI.isOpen() : 'n/a'));
		if (typeof SettingsUI !== 'undefined' && SettingsUI.isOpen()) SettingsUI.show(false);
		if (mode === 'test') toForecast();
	}

	function tests(on) {
		LOG('Cat.tests(' + on + ') mode=' + mode);
		if (!on) { mode = 'forecast'; showMenu(false); return; }

		/* Stop whatever she is doing first. An episode hides the menu when it
		 * starts and puts it back when it ends, so opening the list while one is
		 * running shows the episode instead - the button reads as dead for the
		 * twenty seconds it takes her to finish, and with a hundred and twenty
		 * animations a day one usually is running. */
		if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
		try { Episodes.abort(); } catch (e) {}
		Anim.clear();
		Props.clear();
		Rig.resetAll();
		Actions.setPosture('STAND');
		Anim.to('IDLE');
		start('test');
	}

	return {
		init: init,
		disable: disable,
		play: play,
		back: back,
		tests: tests,
		home: home,
		plan: dumpPlan,
		weather: function () { return wx; }
	};
})();
