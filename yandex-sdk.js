/**
 * Тонкая обёртка над Yandex Games SDK.
 *
 * Безопасна для запуска вне Яндекс Игр: если SDK недоступен (например,
 * локальная разработка), все методы превращаются в no-op, а данные
 * сохраняются в localStorage.
 */

(function () {
    'use strict';

    const LEADERBOARD_NAME = 'best_score';
    const STORAGE_KEY = 'gd_save_v1';
    const INTERSTITIAL_MIN_INTERVAL_MS = 60 * 1000; // не показывать чаще раза в минуту

    const state = {
        ysdk: null,
        player: null,
        leaderboards: null,
        lang: 'ru',
        isAvailable: false,
        lastInterstitialAt: 0,
        ready: false,
    };

    /**
     * Подавляем шумные unhandled promise rejection из самого SDK Яндекса,
     * которые приходят, когда страница не открыта внутри Яндекс.Игр (нет
     * родительского iframe для postMessage). На реальной площадке таких
     * ошибок не будет; все остальные ошибки остаются видимыми.
     */
    window.addEventListener('unhandledrejection', (ev) => {
        const msg = ev.reason && (ev.reason.message || String(ev.reason));
        if (msg && /no parent to post message/i.test(msg)) {
            ev.preventDefault();
        }
    });

    /** Безопасное чтение из localStorage. */
    function readLocal() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    }

    /** Безопасная запись в localStorage. */
    function writeLocal(data) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (e) {
            /* ignore */
        }
    }

    /**
     * Инициализирует SDK. Возвращает Promise, который разрешается всегда —
     * даже если SDK недоступен (в этом случае работаем в offline-режиме).
     */
    async function init() {
        if (typeof YaGames === 'undefined') {
            console.info('[YSDK] YaGames is not defined, running in offline mode');
            state.isAvailable = false;
            return false;
        }

        try {
            state.ysdk = await YaGames.init();
            state.isAvailable = true;
            console.info('[YSDK] Initialized');

            try {
                state.lang = state.ysdk.environment?.i18n?.lang || 'ru';
            } catch (e) {
                state.lang = 'ru';
            }

            try {
                state.player = await state.ysdk.getPlayer({ scopes: false });
                console.info('[YSDK] Player ready, mode:', state.player.getMode?.());
            } catch (e) {
                console.warn('[YSDK] getPlayer failed:', e);
            }

            try {
                state.leaderboards = await state.ysdk.getLeaderboards();
                console.info('[YSDK] Leaderboards ready');
            } catch (e) {
                console.warn('[YSDK] getLeaderboards failed:', e);
            }

            return true;
        } catch (e) {
            console.warn('[YSDK] init failed:', e);
            state.isAvailable = false;
            return false;
        }
    }

    /**
     * Безопасный вызов: проглатывает и синхронные исключения, и unhandled
     * promise rejection от SDK методов (в локальной среде, вне iframe
     * Яндекс Игр, многие вызовы падают с 'No parent to post message').
     */
    function safeCall(fn) {
        try {
            const result = fn();
            if (result && typeof result.catch === 'function') {
                result.catch(() => { /* ignore async rejection */ });
            }
            return result;
        } catch (e) {
            return undefined;
        }
    }

    function signalReady() {
        if (state.ready) return;
        state.ready = true;
        safeCall(() => state.ysdk?.features?.LoadingAPI?.ready?.());
        console.info('[YSDK] LoadingAPI.ready() called');
    }

    /** Сообщить SDK, что начался игровой процесс (для умного показа рекламы). */
    function gameplayStart() {
        safeCall(() => state.ysdk?.features?.GameplayAPI?.start?.());
    }

    /** Сообщить SDK, что игровой процесс остановлен. */
    function gameplayStop() {
        safeCall(() => state.ysdk?.features?.GameplayAPI?.stop?.());
    }

    /**
     * Показать межстраничную рекламу (fullscreen). Подходит для пауз —
     * между попытками, при переходе из меню в игру и т.п.
     * Возвращает Promise<boolean> — была ли реклама показана.
     *
     * Соблюдается минимальный интервал между показами, чтобы не нарушать
     * требования Yandex Advertising Network.
     */
    function showInterstitial() {
        return new Promise((resolve) => {
            const now = Date.now();
            if (now - state.lastInterstitialAt < INTERSTITIAL_MIN_INTERVAL_MS) {
                resolve(false);
                return;
            }
            if (!state.ysdk?.adv?.showFullscreenAdv) {
                resolve(false);
                return;
            }

            let settled = false;
            const finish = (wasShown) => {
                if (settled) return;
                settled = true;
                if (wasShown) state.lastInterstitialAt = Date.now();
                resolve(!!wasShown);
            };

            try {
                state.ysdk.adv.showFullscreenAdv({
                    callbacks: {
                        onOpen: () => console.info('[YSDK] Interstitial opened'),
                        onClose: (wasShown) => finish(wasShown),
                        onError: (err) => {
                            console.warn('[YSDK] Interstitial error', err);
                            finish(false);
                        },
                    },
                });
            } catch (e) {
                console.warn('[YSDK] showFullscreenAdv failed:', e);
                finish(false);
            }
        });
    }

    /**
     * Показать видеорекламу с вознаграждением.
     * Возвращает Promise<boolean> — получил ли игрок награду (onRewarded).
     */
    function showRewarded() {
        return new Promise((resolve) => {
            if (!state.ysdk?.adv?.showRewardedVideo) {
                resolve(false);
                return;
            }

            let rewarded = false;
            let settled = false;

            const finish = (granted) => {
                if (settled) return;
                settled = true;
                resolve(granted);
            };

            try {
                state.ysdk.adv.showRewardedVideo({
                    callbacks: {
                        onOpen: () => console.info('[YSDK] Rewarded opened'),
                        onRewarded: () => {
                            console.info('[YSDK] Rewarded granted');
                            rewarded = true;
                        },
                        onClose: () => {
                            console.info('[YSDK] Rewarded closed, granted:', rewarded);
                            finish(rewarded);
                        },
                        onError: (err) => {
                            console.warn('[YSDK] Rewarded error', err);
                            finish(false);
                        },
                    },
                });
            } catch (e) {
                console.warn('[YSDK] showRewardedVideo failed:', e);
                finish(false);
            }
        });
    }

    /**
     * Сохранить данные игрока (best score и т.п.). Дублирует запись в localStorage,
     * чтобы прогресс не терялся вне Яндекс.Игр.
     */
    async function saveData(data) {
        writeLocal({ ...readLocal(), ...data });

        if (!state.player?.setData) return;
        try {
            await state.player.setData(data, true);
        } catch (e) {
            console.warn('[YSDK] setData failed:', e);
        }
    }

    /**
     * Загрузить данные игрока. Возвращает объект, объединённый из
     * Yandex storage и localStorage (приоритет — у Yandex).
     */
    async function loadData(keys) {
        const local = readLocal();

        if (!state.player?.getData) return local;

        try {
            const remote = await state.player.getData(keys);
            return { ...local, ...remote };
        } catch (e) {
            console.warn('[YSDK] getData failed:', e);
            return local;
        }
    }

    /** Отправить результат в лидерборд (тихо игнорирует, если SDK недоступен). */
    async function submitScore(score) {
        if (!state.leaderboards?.setLeaderboardScore) return;
        try {
            await state.leaderboards.setLeaderboardScore(LEADERBOARD_NAME, score);
        } catch (e) {
            console.warn('[YSDK] setLeaderboardScore failed:', e);
        }
    }

    /**
     * Получить топ лидерборда. Возвращает структуру с массивом entries.
     * Если SDK недоступен — возвращает null.
     */
    async function getLeaderboard(top = 10, around = 3) {
        if (!state.leaderboards?.getLeaderboardEntries) return null;
        try {
            return await state.leaderboards.getLeaderboardEntries(LEADERBOARD_NAME, {
                quantityTop: top,
                includeUser: true,
                quantityAround: around,
            });
        } catch (e) {
            console.warn('[YSDK] getLeaderboardEntries failed:', e);
            return null;
        }
    }

    /** Имя текущего игрока (для лидерборда / приветствия). */
    function getPlayerName() {
        try {
            return state.player?.getName?.() || '';
        } catch (e) {
            return '';
        }
    }

    function isAvailable() {
        return state.isAvailable;
    }

    function getLang() {
        return state.lang;
    }

    // Экспортируем API в window
    window.YSDK = {
        init,
        signalReady,
        gameplayStart,
        gameplayStop,
        showInterstitial,
        showRewarded,
        saveData,
        loadData,
        submitScore,
        getLeaderboard,
        getPlayerName,
        isAvailable,
        getLang,
    };
})();
