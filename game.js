/**
 * Geometry Dash — основной игровой модуль.
 *
 * Архитектура:
 *  - state              — единое состояние игры
 *  - input              — клавиатура + тап
 *  - generateChunk()    — процедурная генерация препятствий
 *  - update(dt)         — физика, столкновения, прогрессия
 *  - render()           — рисование на canvas
 *  - loop(ts)           — requestAnimationFrame цикл
 *  - UI helpers         — переключение оверлеев
 */

(function () {
    'use strict';

    // === Константы ===
    const GROUND_HEIGHT_RATIO = 0.18; // высота "земли" относительно высоты канваса
    const GRAVITY = 2400;             // px/s^2
    const JUMP_VELOCITY = -820;       // px/s
    const BASE_SPEED = 360;           // px/s — начальная скорость скролла
    const MAX_SPEED = 720;            // px/s — макс. скорость
    const SPEED_GROWTH = 6;           // px/s за каждую секунду живой игры
    const PLAYER_SIZE = 44;           // px
    const SCORE_PER_SEC = 12;         // очки в секунду
    const SHIELD_DURATION_MS = 3000;
    const COLORS = {
        sky: '#0b0d1a',
        ground: '#1a1d35',
        groundTop: '#00f0ff',
        gridA: 'rgba(0, 240, 255, 0.06)',
        gridB: 'rgba(255, 43, 214, 0.04)',
        playerStart: '#00f0ff',
        playerEnd: '#ff2bd6',
        spike: '#ff2bd6',
        spikeShadow: '#7a1166',
        block: '#fff200',
        blockShadow: '#7a6500',
        shield: 'rgba(0, 240, 255, 0.6)',
    };

    // === DOM ===
    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');
    const ui = {
        hud:           document.getElementById('hud'),
        score:         document.getElementById('score'),
        best:          document.getElementById('best'),
        attempt:       document.getElementById('attempt'),
        menuBest:      document.getElementById('menu-best'),
        loading:       document.getElementById('loading-screen'),
        menu:          document.getElementById('menu-screen'),
        gameover:      document.getElementById('gameover-screen'),
        leaderboard:   document.getElementById('leaderboard-screen'),
        lbList:        document.getElementById('leaderboard-list'),
        pause:         document.getElementById('pause-screen'),
        finalScore:    document.getElementById('final-score'),
        finalBest:     document.getElementById('final-best'),
        finalAttempt:  document.getElementById('final-attempt'),
        newRecord:     document.getElementById('new-record'),
        tapHint:       document.getElementById('tap-hint'),
        btnPlay:       document.getElementById('btn-play'),
        btnLb:         document.getElementById('btn-leaderboard'),
        btnLbClose:    document.getElementById('btn-lb-close'),
        btnRevive:     document.getElementById('btn-revive'),
        btnRetry:      document.getElementById('btn-retry'),
        btnMenu:       document.getElementById('btn-menu'),
        btnResume:     document.getElementById('btn-resume'),
    };

    // === Состояние ===
    const state = {
        mode: 'loading', // 'loading' | 'menu' | 'playing' | 'gameover' | 'leaderboard' | 'pause'
        running: false,
        lastTs: 0,
        elapsed: 0,
        cameraX: 0,
        speed: BASE_SPEED,
        score: 0,
        best: 0,
        attempt: 0,
        deathsSinceAd: 0,
        // player
        player: {
            x: 0, y: 0,
            vy: 0,
            size: PLAYER_SIZE,
            rotation: 0,
            onGround: true,
            alive: true,
            shieldUntil: 0,
        },
        // мир: список «чанков» — каждый чанк содержит препятствия
        chunks: [],
        chunkAheadX: 0,
        // визуал
        bgStars: [],
        particles: [],
        groundY: 0,
        // защита от случайного клика после показа рекламы
        ignoreInputUntil: 0,
    };

    // === Утилиты ===
    const rand = (a, b) => a + Math.random() * (b - a);
    const irand = (a, b) => Math.floor(rand(a, b + 1));

    function showOverlay(name) {
        ['loading', 'menu', 'gameover', 'leaderboard', 'pause'].forEach((k) => {
            if (ui[k]) ui[k].classList.toggle('hidden', k !== name);
        });
    }

    function hideAllOverlays() {
        ['loading', 'menu', 'gameover', 'leaderboard', 'pause'].forEach((k) => {
            if (ui[k]) ui[k].classList.add('hidden');
        });
    }

    function fmt(n) {
        return Math.floor(n).toLocaleString('ru-RU');
    }

    // === Resize ===
    function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = window.innerWidth;
        const h = window.innerHeight;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        state.groundY = Math.floor(h * (1 - GROUND_HEIGHT_RATIO));
        // Если игрок ещё не родился — поставим его на новую землю
        if (state.player.onGround) {
            state.player.y = state.groundY - state.player.size;
        }
    }

    // === Звёзды на фоне ===
    function generateStars() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const count = Math.floor((w * h) / 9000);
        state.bgStars = [];
        for (let i = 0; i < count; i++) {
            state.bgStars.push({
                x: rand(0, w),
                y: rand(0, h * 0.85),
                r: rand(0.4, 1.6),
                a: rand(0.2, 0.9),
                speed: rand(8, 30),
                twinkleOffset: rand(0, Math.PI * 2),
            });
        }
    }

    // === Генерация препятствий ===
    /**
     * Чанк — горизонтальный отрезок мира длиной chunkW.
     * Возвращает массив препятствий с абсолютными координатами относительно мира.
     */
    function generateChunk(startX) {
        const obstacles = [];
        const w = window.innerWidth;
        const chunkW = Math.max(w, 800);
        const groundY = state.groundY;

        // Сложность зависит от прошедшего времени
        const difficulty = Math.min(1, state.elapsed / 60);
        const minGap = 240 - difficulty * 60;   // 240 -> 180
        const maxGap = 420 - difficulty * 100;  // 420 -> 320
        const spikeBlockChance = 0.35 + difficulty * 0.25;
        const doubleSpikeChance = 0.18 + difficulty * 0.3;

        let x = startX + rand(minGap, maxGap);
        while (x < startX + chunkW) {
            const r = Math.random();
            if (r < spikeBlockChance) {
                // блок на земле (можно перепрыгнуть)
                const bw = irand(50, 90);
                const bh = irand(36, 64);
                obstacles.push({
                    type: 'block',
                    x,
                    y: groundY - bh,
                    w: bw,
                    h: bh,
                });
                x += bw + rand(minGap, maxGap);
            } else {
                // шипы (один или несколько подряд)
                const count = Math.random() < doubleSpikeChance ? irand(2, 3) : 1;
                const sw = 36;
                const sh = 40;
                for (let i = 0; i < count; i++) {
                    obstacles.push({
                        type: 'spike',
                        x: x + i * sw,
                        y: groundY - sh,
                        w: sw,
                        h: sh,
                    });
                }
                x += count * sw + rand(minGap, maxGap);
            }
        }

        return { startX, endX: startX + chunkW, obstacles };
    }

    function maintainWorld() {
        const w = window.innerWidth;
        // удаляем чанки за камерой
        while (state.chunks.length && state.chunks[0].endX < state.cameraX - 200) {
            state.chunks.shift();
        }
        // генерируем чанки впереди
        while (state.chunkAheadX < state.cameraX + w * 2) {
            const chunk = generateChunk(state.chunkAheadX);
            state.chunks.push(chunk);
            state.chunkAheadX = chunk.endX;
        }
    }

    // === Игрок ===
    function resetPlayer() {
        const w = window.innerWidth;
        state.player.x = Math.floor(w * 0.22);
        state.player.y = state.groundY - state.player.size;
        state.player.vy = 0;
        state.player.rotation = 0;
        state.player.onGround = true;
        state.player.alive = true;
        state.player.shieldUntil = 0;
    }

    function jump() {
        if (!state.player.alive) return;
        if (!state.player.onGround) return;
        state.player.vy = JUMP_VELOCITY;
        state.player.onGround = false;
    }

    function activateShield(durationMs) {
        state.player.shieldUntil = performance.now() + durationMs;
    }

    function hasShield() {
        return performance.now() < state.player.shieldUntil;
    }

    // === Столкновения ===
    function checkCollisions() {
        const p = state.player;
        // hitbox чуть меньше визуала, чтобы было справедливо
        const inset = 6;
        const px = p.x + inset;
        const py = p.y + inset;
        const pw = p.size - inset * 2;
        const ph = p.size - inset * 2;

        for (const chunk of state.chunks) {
            for (const o of chunk.obstacles) {
                // мир -> экран
                const ox = o.x - state.cameraX;
                if (ox + o.w < px - 50) continue;
                if (ox > px + pw + 50) break;

                if (o.type === 'block') {
                    if (px + pw > ox && px < ox + o.w &&
                        py + ph > o.y && py < o.y + o.h) {
                        // если игрок падает сверху и касается верхней грани — приземление
                        const fromAbove = p.vy >= 0 && (py + ph - p.vy * 0.016) <= o.y + 4;
                        if (fromAbove) {
                            p.y = o.y - p.size;
                            p.vy = 0;
                            p.onGround = true;
                            p.rotation = 0;
                        } else {
                            return true; // боковое столкновение — смерть
                        }
                    }
                } else if (o.type === 'spike') {
                    // треугольный шип — приближённо берём верхнюю треть как опасную зону
                    const sx = ox + o.w * 0.5;
                    const danger = {
                        x: ox + o.w * 0.2,
                        y: o.y + o.h * 0.25,
                        w: o.w * 0.6,
                        h: o.h * 0.75,
                    };
                    if (px + pw > danger.x && px < danger.x + danger.w &&
                        py + ph > danger.y && py < danger.y + danger.h) {
                        return true;
                    }
                    // лёгкое касание пика — тоже смерть, но без шила
                    void sx;
                }
            }
        }
        return false;
    }

    // === Частицы ===
    function emitTrail() {
        if (!state.player.alive) return;
        if (state.player.onGround && state.running) {
            state.particles.push({
                x: state.player.x + state.player.size * 0.3,
                y: state.player.y + state.player.size - 2,
                vx: rand(-40, 0),
                vy: rand(-40, -10),
                life: 0.4,
                age: 0,
                color: 'rgba(0, 240, 255, 0.9)',
                size: rand(2, 4),
            });
        }
    }

    function emitExplosion(x, y) {
        for (let i = 0; i < 36; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = rand(120, 380);
            state.particles.push({
                x, y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: rand(0.5, 1.0),
                age: 0,
                color: i % 2 ? 'rgba(255, 43, 214, 0.95)' : 'rgba(0, 240, 255, 0.95)',
                size: rand(3, 7),
            });
        }
    }

    function updateParticles(dt) {
        for (let i = state.particles.length - 1; i >= 0; i--) {
            const p = state.particles[i];
            p.age += dt;
            if (p.age >= p.life) {
                state.particles.splice(i, 1);
                continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += 600 * dt;
        }
    }

    // === Логика обновления ===
    function update(dt) {
        if (!state.running) return;

        state.elapsed += dt;
        // плавный рост скорости
        state.speed = Math.min(MAX_SPEED, BASE_SPEED + state.elapsed * SPEED_GROWTH);
        state.cameraX += state.speed * dt;
        state.score += SCORE_PER_SEC * dt * (state.speed / BASE_SPEED);

        // физика игрока
        const p = state.player;
        p.vy += GRAVITY * dt;
        p.y += p.vy * dt;

        if (p.y + p.size >= state.groundY) {
            p.y = state.groundY - p.size;
            p.vy = 0;
            p.onGround = true;
            p.rotation = 0;
        } else {
            p.onGround = false;
            p.rotation += dt * 6; // вращение в воздухе
        }

        // звёзды двигаются параллаксом
        for (const s of state.bgStars) {
            s.x -= s.speed * dt * (state.speed / BASE_SPEED);
            if (s.x < -4) {
                s.x = window.innerWidth + 4;
                s.y = rand(0, window.innerHeight * 0.85);
            }
        }

        emitTrail();
        updateParticles(dt);
        maintainWorld();

        // коллизии
        if (p.alive && checkCollisions()) {
            if (hasShield()) {
                // щит спасает, но не от этого фрейма — даём ещё прыжок
                p.vy = JUMP_VELOCITY * 0.7;
                p.onGround = false;
            } else {
                onPlayerDeath();
            }
        }

        // HUD
        ui.score.textContent = fmt(state.score);
    }

    // === Рендер ===
    function render() {
        const w = window.innerWidth;
        const h = window.innerHeight;

        // фон (градиент уже на CSS, но добавим лёгкий "пульс")
        ctx.clearRect(0, 0, w, h);

        // звёзды
        const t = performance.now() * 0.001;
        for (const s of state.bgStars) {
            const a = s.a * (0.6 + 0.4 * Math.sin(t * 2 + s.twinkleOffset));
            ctx.fillStyle = `rgba(255, 255, 255, ${a})`;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fill();
        }

        // сетка пола
        drawGroundGrid();

        // препятствия
        for (const chunk of state.chunks) {
            for (const o of chunk.obstacles) {
                const x = o.x - state.cameraX;
                if (x + o.w < -10 || x > w + 10) continue;
                if (o.type === 'block') drawBlock(x, o.y, o.w, o.h);
                else if (o.type === 'spike') drawSpike(x, o.y, o.w, o.h);
            }
        }

        // земля
        drawGround();

        // частицы — нижний слой
        for (const p of state.particles) {
            const alpha = 1 - p.age / p.life;
            ctx.fillStyle = p.color.replace(/[\d.]+\)$/g, `${alpha.toFixed(2)})`);
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }

        // игрок
        if (state.player.alive) {
            drawPlayer();
        }
    }

    function drawGroundGrid() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const gy = state.groundY;
        const gridSize = 48;
        const offset = state.cameraX % gridSize;

        ctx.save();
        // вертикальные линии за землёй (параллакс перспективы)
        ctx.strokeStyle = COLORS.gridA;
        ctx.lineWidth = 1;
        for (let x = -offset; x < w; x += gridSize) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, gy);
            ctx.stroke();
        }
        // горизонтальные линии в небе
        ctx.strokeStyle = COLORS.gridB;
        for (let y = 0; y < gy; y += gridSize) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
        }
        ctx.restore();
    }

    function drawGround() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const gy = state.groundY;
        ctx.fillStyle = COLORS.ground;
        ctx.fillRect(0, gy, w, h - gy);

        // верхняя неоновая линия
        ctx.fillStyle = COLORS.groundTop;
        ctx.shadowColor = COLORS.groundTop;
        ctx.shadowBlur = 16;
        ctx.fillRect(0, gy - 2, w, 3);
        ctx.shadowBlur = 0;

        // штрихи под землёй (как у GD)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        const stripe = 32;
        const offset = state.cameraX % stripe;
        for (let x = -offset; x < w; x += stripe) {
            ctx.fillRect(x, gy + 6, 2, h - gy - 6);
        }
    }

    function drawBlock(x, y, w, h) {
        ctx.save();
        ctx.fillStyle = COLORS.block;
        ctx.shadowColor = COLORS.block;
        ctx.shadowBlur = 12;
        ctx.fillRect(x, y, w, h);
        ctx.shadowBlur = 0;
        // тень снизу
        ctx.fillStyle = COLORS.blockShadow;
        ctx.fillRect(x, y + h - 6, w, 6);
        // блик сверху
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.fillRect(x + 2, y + 2, w - 4, 3);
        ctx.restore();
    }

    function drawSpike(x, y, w, h) {
        ctx.save();
        ctx.fillStyle = COLORS.spike;
        ctx.shadowColor = COLORS.spike;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(x, y + h);
        ctx.lineTo(x + w / 2, y);
        ctx.lineTo(x + w, y + h);
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        // блик
        ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y);
        ctx.lineTo(x + w / 2 + 4, y + h * 0.4);
        ctx.lineTo(x + w / 2 - 4, y + h * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    function drawPlayer() {
        const p = state.player;
        ctx.save();
        ctx.translate(p.x + p.size / 2, p.y + p.size / 2);
        ctx.rotate(p.rotation);

        // щит
        if (hasShield()) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.75, 0, Math.PI * 2);
            ctx.strokeStyle = COLORS.shield;
            ctx.lineWidth = 3;
            ctx.shadowColor = COLORS.shield;
            ctx.shadowBlur = 20;
            ctx.stroke();
            ctx.restore();
        }

        // градиентный квадрат
        const grad = ctx.createLinearGradient(-p.size / 2, -p.size / 2, p.size / 2, p.size / 2);
        grad.addColorStop(0, COLORS.playerStart);
        grad.addColorStop(1, COLORS.playerEnd);
        ctx.fillStyle = grad;
        ctx.shadowColor = COLORS.playerStart;
        ctx.shadowBlur = 18;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.shadowBlur = 0;

        // глазик / иконка
        ctx.fillStyle = '#0b0d1a';
        ctx.fillRect(-p.size * 0.18, -p.size * 0.18, p.size * 0.12, p.size * 0.12);
        ctx.fillRect(p.size * 0.06, -p.size * 0.18, p.size * 0.12, p.size * 0.12);
        ctx.fillRect(-p.size * 0.14, p.size * 0.08, p.size * 0.28, p.size * 0.06);

        ctx.restore();
    }

    // === Цикл ===
    function loop(ts) {
        if (!state.lastTs) state.lastTs = ts;
        const dt = Math.min(0.05, (ts - state.lastTs) / 1000);
        state.lastTs = ts;

        if (state.mode === 'playing') {
            update(dt);
        } else {
            // лёгкая анимация фона на меню
            for (const s of state.bgStars) {
                s.x -= s.speed * dt * 0.5;
                if (s.x < -4) {
                    s.x = window.innerWidth + 4;
                    s.y = rand(0, window.innerHeight * 0.85);
                }
            }
            updateParticles(dt);
        }

        render();
        requestAnimationFrame(loop);
    }

    // === Управление режимами ===
    async function showMenu() {
        state.mode = 'menu';
        state.running = false;
        try { window.YSDK?.gameplayStop(); } catch (e) { /* ignore */ }

        // загрузить рекорд
        const data = await window.YSDK?.loadData(['bestScore']);
        state.best = Math.max(state.best, Math.floor(data?.bestScore || 0));
        ui.menuBest.textContent = fmt(state.best);
        ui.best.textContent = fmt(state.best);

        showOverlay('menu');
        ui.hud.classList.add('hidden');
    }

    async function startGame() {
        // защита от случайного двойного запуска
        if (state.mode === 'playing') return;

        // первая попытка или новая
        state.attempt += 1;
        state.score = 0;
        state.elapsed = 0;
        state.speed = BASE_SPEED;
        state.cameraX = 0;
        state.chunks = [];
        // безопасная стартовая зона: первые препятствия не ближе ~0.7 ширины экрана,
        // чтобы у игрока было время отреагировать на первое падение.
        state.chunkAheadX = Math.floor(window.innerWidth * 0.7);
        state.particles = [];
        resetPlayer();
        maintainWorld();

        ui.score.textContent = '0';
        ui.attempt.textContent = String(state.attempt);
        ui.best.textContent = fmt(state.best);
        ui.hud.classList.remove('hidden');

        hideAllOverlays();
        state.mode = 'playing';
        state.running = true;
        state.lastTs = 0;

        try { window.YSDK?.gameplayStart(); } catch (e) { /* ignore */ }

        // межстраничная реклама перед стартом, начиная со второй попытки
        // (не показываем перед первой игрой, чтобы не раздражать новых игроков)
        if (state.attempt > 1 && state.deathsSinceAd >= 2) {
            state.deathsSinceAd = 0;
            // не блокируем старт — реклама асинхронна
            window.YSDK?.showInterstitial().then(() => {});
        }
    }

    async function onPlayerDeath() {
        if (!state.player.alive) return;
        state.player.alive = false;
        state.running = false;
        state.mode = 'gameover';
        state.deathsSinceAd += 1;
        try { window.YSDK?.gameplayStop(); } catch (e) { /* ignore */ }

        // взрыв на месте игрока
        emitExplosion(
            state.player.x + state.player.size / 2,
            state.player.y + state.player.size / 2,
        );

        const finalScore = Math.floor(state.score);
        const isNewRecord = finalScore > state.best;
        if (isNewRecord) {
            state.best = finalScore;
            await window.YSDK?.saveData({ bestScore: finalScore });
            window.YSDK?.submitScore(finalScore);
        }

        ui.finalScore.textContent = fmt(finalScore);
        ui.finalBest.textContent = fmt(state.best);
        ui.finalAttempt.textContent = String(state.attempt);
        ui.newRecord.classList.toggle('hidden', !isNewRecord);
        ui.best.textContent = fmt(state.best);

        // небольшая задержка для зрелищности взрыва
        setTimeout(() => showOverlay('gameover'), 600);
    }

    async function reviveWithAd() {
        if (state.mode !== 'gameover') return;
        const granted = await window.YSDK?.showRewarded();
        if (!granted) {
            // если рекламы нет (или игрок закрыл) — просто молчим, кнопки остаются
            console.info('[GAME] Rewarded not granted');
            return;
        }
        // возрождение
        hideAllOverlays();
        ui.hud.classList.remove('hidden');
        // ставим игрока чуть выше земли с щитом
        state.player.alive = true;
        state.player.vy = JUMP_VELOCITY;
        state.player.y = state.groundY - state.player.size - 60;
        state.player.onGround = false;
        activateShield(SHIELD_DURATION_MS);
        // отодвинуть камеру чуть назад, чтобы дать пространство
        state.cameraX = Math.max(0, state.cameraX - 80);
        state.mode = 'playing';
        state.running = true;
        state.lastTs = 0;
        state.ignoreInputUntil = performance.now() + 200;
        try { window.YSDK?.gameplayStart(); } catch (e) { /* ignore */ }
    }

    async function showLeaderboard() {
        ui.lbList.innerHTML = '<p class="hint">Загрузка...</p>';
        showOverlay('leaderboard');
        const data = await window.YSDK?.getLeaderboard(10, 2);
        if (!data || !Array.isArray(data.entries) || data.entries.length === 0) {
            ui.lbList.innerHTML = '<p class="hint">Лидерборд недоступен.<br>Запусти игру через Яндекс Игры, чтобы увидеть результаты других игроков.</p>';
            return;
        }
        const rows = data.entries.map((e) => {
            const me = e.player?.uniqueID && data.userRank && e.rank === data.userRank;
            const avatar = e.player?.getAvatarSrc?.('small') || '';
            const name = e.player?.publicName || e.player?.lang || 'Игрок';
            return `
                <div class="lb-row${me ? ' lb-me' : ''}">
                    <div class="lb-rank">#${e.rank}</div>
                    <div class="lb-avatar">${avatar ? `<img src="${avatar}" alt="">` : ''}</div>
                    <div class="lb-name">${escapeHtml(name)}</div>
                    <div class="lb-score">${fmt(e.score)}</div>
                </div>
            `;
        }).join('');
        ui.lbList.innerHTML = rows;
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        })[c]);
    }

    // === Ввод ===
    function bindInput() {
        const handle = (ev) => {
            if (performance.now() < state.ignoreInputUntil) return;
            if (state.mode !== 'playing') return;
            jump();
            if (ev && ev.preventDefault) ev.preventDefault();
        };

        window.addEventListener('keydown', (ev) => {
            if (ev.code === 'Space' || ev.code === 'ArrowUp' || ev.code === 'KeyW') {
                if (state.mode === 'menu') startGame();
                else handle(ev);
            } else if (ev.code === 'Escape') {
                if (state.mode === 'playing') togglePause();
            }
        });

        // тач/клик — только по канвасу, чтобы кнопки UI не триггерили прыжок
        const onPointer = (ev) => {
            if (state.mode === 'playing') {
                handle(ev);
            }
        };
        canvas.addEventListener('pointerdown', onPointer);
        canvas.addEventListener('touchstart', onPointer, { passive: false });

        // visibilitychange — пауза при сворачивании
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && state.mode === 'playing') {
                togglePause();
            }
        });
    }

    function togglePause() {
        if (state.mode === 'playing') {
            state.mode = 'pause';
            state.running = false;
            try { window.YSDK?.gameplayStop(); } catch (e) { /* ignore */ }
            showOverlay('pause');
        } else if (state.mode === 'pause') {
            hideAllOverlays();
            ui.hud.classList.remove('hidden');
            state.mode = 'playing';
            state.running = true;
            state.lastTs = 0;
            try { window.YSDK?.gameplayStart(); } catch (e) { /* ignore */ }
        }
    }

    function bindUI() {
        ui.btnPlay.addEventListener('click', () => startGame());
        ui.btnLb.addEventListener('click', () => showLeaderboard());
        ui.btnLbClose.addEventListener('click', () => showMenu());
        ui.btnRevive.addEventListener('click', () => reviveWithAd());
        ui.btnRetry.addEventListener('click', () => startGame());
        ui.btnMenu.addEventListener('click', () => showMenu());
        ui.btnResume.addEventListener('click', () => togglePause());
    }

    // === Bootstrap ===
    async function boot() {
        resize();
        window.addEventListener('resize', resize);
        window.addEventListener('orientationchange', resize);
        generateStars();

        bindInput();
        bindUI();

        requestAnimationFrame(loop);

        // Инициализируем SDK (если доступен)
        try {
            await window.YSDK?.init();
        } catch (e) {
            console.warn('[GAME] YSDK init threw:', e);
        }

        // Загружаем сохранённый рекорд
        try {
            const data = await window.YSDK?.loadData(['bestScore']);
            state.best = Math.floor(data?.bestScore || 0);
        } catch (e) {
            /* ignore */
        }
        ui.menuBest.textContent = fmt(state.best);
        ui.best.textContent = fmt(state.best);

        // Сообщаем Яндексу, что мы готовы (скрываем системный прелоадер)
        try {
            window.YSDK?.signalReady();
        } catch (e) {
            /* ignore */
        }

        // Показываем меню
        await showMenu();
    }

    // Запуск после загрузки DOM
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
