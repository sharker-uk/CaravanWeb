(() => {
    'use strict';

    function createEngine(host, surface, scene, transparent, preserveDrawingBuffer = false) {
        const Phaser = window.Phaser;
        if (!Phaser) return null;
        try {
            return new Phaser.Game({
                type: Phaser.AUTO,
                parent: host,
                width: surface.width,
                height: surface.height,
                backgroundColor: '#4a5d33',
                transparent,
                preserveDrawingBuffer,
                pixelArt: true,
                banner: false,
                audio: { noAudio: true },
                input: { keyboard: false, mouse: false, touch: false, gamepad: false },
                scene
            });
        } catch (error) {
            console.warn('Phaser could not start. Using the existing park renderer.', error);
            return null;
        }
    }

    function createTerrain(host, surface, tileSize, colors, frame) {
        let layer, camera;
        const engine = createEngine(host, surface, {
            update(time, delta) { frame(time, delta); }
        }, false);
        if (!engine) return null;
        return {
            draw(tiles, view) {
                const scene = engine.scene.getScenes(true)[0];
                if (!scene) return false;
                if (!layer) {
                    const atlas = document.createElement('canvas');
                    atlas.width = tileSize * colors.length;
                    atlas.height = tileSize;
                    const pixels = atlas.getContext('2d');
                    colors.forEach((color, index) => {
                        pixels.fillStyle = color;
                        pixels.fillRect(index * tileSize, 0, tileSize, tileSize);
                    });
                    scene.textures.addCanvas('farm-ground', atlas);
                    const map = scene.make.tilemap({
                        data: tiles.map((row, y) => row.map((tile, x) => terrainIndex(tile, x, y))),
                        tileWidth: tileSize,
                        tileHeight: tileSize
                    });
                    const tileset = map.addTilesetImage('farm-ground');
                    layer = map.createLayer(0, tileset);
                    camera = scene.cameras.main.setOrigin(0);
                }
                // Park edits can mutate the existing tile objects in place.
                for (let y = 0; y < tiles.length; y++) {
                    const row = tiles[y];
                    for (let x = 0; x < row.length; x++) {
                        const tile = layer.getTileAt(x, y);
                        const index = terrainIndex(row[x], x, y);
                        if (tile.index !== index) tile.index = index;
                    }
                }
                if (engine.scale.width !== surface.width || engine.scale.height !== surface.height) {
                    engine.scale.resize(surface.width, surface.height);
                }
                camera.setZoom(view.zoom).setScroll(-view.x / view.zoom, -view.y / view.zoom);
                return true;
            }
        };
    }

    function terrainIndex(tile, x, y) {
        if (tile.terrain === 'sand') return 3;
        if (tile.terrain === 'water') return 4;
        return (x + y) % 3;
    }

    function createWalker(svg, frame) {
        const host = document.createElement('div');
        host.className = 'phaser-walker';
        host.setAttribute('aria-hidden', 'true');
        host.style.cssText = 'position:absolute;inset:0;pointer-events:none';
        svg.after(host);
        let avatar, texture, avatarKey, walkerScene, foreground;
        const images = new Map();
        const scenery = new Map();

        function setScenery(nodes) {
            const current = new Set();
            for (const node of nodes) {
                const url = node.getAttribute('href');
                const x = Number(node.getAttribute('x'));
                const y = Number(node.getAttribute('y'));
                const width = Number(node.getAttribute('width'));
                const height = Number(node.getAttribute('height'));
                const alpha = Number(node.parentElement.getAttribute('opacity') ?? 1);
                const tree = node.getAttribute('data-walk-scenery') === 'tree';
                const key = JSON.stringify([url, x, y, width, height, alpha, tree]);
                current.add(key);
                const existing = scenery.get(key);
                if (existing) {
                    existing.node = node;
                    continue;
                }
                if (!images.has(url)) {
                    const image = new Image();
                    image.src = url;
                    images.set(url, image);
                }
                scenery.set(key, { node, url, x, y, width, height, alpha, tree });
            }
            for (const [key, entry] of scenery) {
                if (current.has(key)) continue;
                entry.sprite?.destroy();
                scenery.delete(key);
            }
        }

        function drawScenery(view, width, height, project, playerDepth) {
            for (const entry of scenery.values()) {
                const { node } = entry;
                const [x, y] = project(entry.x + entry.width / 2, entry.y + entry.height, view, width, height);
                const margin = Math.hypot(entry.width, entry.height) * view.zoom;
                if (x < -margin || x > width + margin || y < -margin || y > height + margin) {
                    entry.sprite?.setVisible(false);
                    continue;
                }
                if (!entry.sprite) {
                    const image = images.get(entry.url);
                    if (!image.complete || !image.naturalWidth) continue;
                    if (!walkerScene.textures.exists(entry.url)) walkerScene.textures.addImage(entry.url, image);
                    const ratio = Math.min(entry.width / image.naturalWidth, entry.height / image.naturalHeight);
                    entry.drawWidth = image.naturalWidth * ratio;
                    entry.drawHeight = image.naturalHeight * ratio;
                    entry.sprite = walkerScene.add.image(0, 0, entry.url).setOrigin(0.5, 1).setAlpha(entry.alpha);
                }
                // Canopies in front of the player's feet render in an explicit foreground pass.
                const inFront = entry.tree && y >= playerDepth;
                if (inFront && entry.sprite.displayList !== foreground) foreground.add(entry.sprite);
                if (!inFront && entry.sprite.displayList === foreground) walkerScene.children.add(entry.sprite);
                entry.sprite.setPosition(x, y).setDepth(y).setAngle(view.rotation)
                    .setDisplaySize(entry.drawWidth * view.zoom, entry.drawHeight * view.zoom * view.tilt)
                    .setVisible(true);
                if (!node.hasAttribute('visibility')) node.setAttribute('visibility', 'hidden');
            }
        }
        const engine = createEngine(host, { width: 1, height: 1 }, {
            create() {
                walkerScene = this;
                texture = this.textures.createCanvas('park-walker', 32, 40);
                foreground = this.add.layer().setDepth(Number.MAX_SAFE_INTEGER);
                // drawCharacter places the soles 16 texture pixels below its draw origin.
                avatar = this.add.image(0, 0, texture.key).setOrigin(0.5, 39 / 40).setVisible(false);
            },
            update(time, delta) { frame(time, delta); }
        }, true);
        if (!engine) {
            host.remove();
            return null;
        }
        return {
            setScenery,
            draw(player, appearance, view, width, height, project, unit) {
                if (!avatar) return false;
                // Keep the avatar with SVG scenery until all tree textures are available.
                for (const entry of scenery.values()) {
                    const image = images.get(entry.url);
                    if (entry.tree && (!image.complete || !image.naturalWidth)) return false;
                }
                const w = Math.max(1, Math.round(width));
                const h = Math.max(1, Math.round(height));
                if (engine.scale.width !== w || engine.scale.height !== h) engine.scale.resize(w, h);
                const key = JSON.stringify(appearance);
                if (key !== avatarKey) {
                    texture.clear();
                    window.CharacterSystem.drawCharacter(texture.getContext(), appearance, 16, 23, 2);
                    texture.refresh();
                    avatarKey = key;
                }
                const [x, y] = project(player.x * unit, player.y * unit, view, width, height);
                drawScenery(view, width, height, project, y);
                avatar.setPosition(x, y).setDepth(y).setScale(view.zoom, view.zoom * view.tilt)
                    .setAngle(view.rotation).setVisible(true);
                return true;
            },
            hide() {
                avatar?.setVisible(false);
                for (const entry of scenery.values()) {
                    entry.sprite?.setVisible(false);
                    entry.node.removeAttribute('visibility');
                }
            }
        };
    }

    function createFarmTerrain(host, width, height, unit, onReady) {
        const surfaces = ['grass', 'sand', 'tarmac', 'paving'];
        let layer, engine, tiles, west, rendered = [], waitingForPaint = false;

        function redraw() {
            if (!layer || !tiles) return;
            let dirty = false;
            for (let y = 0; y < tiles.length; y++) {
                const row = rendered[y] ||= [];
                for (let x = west; x < tiles[y].length; x++) {
                    const tile = tiles[y][x];
                    // Water stays on the SVG shoreline layer.
                    const index = tile.path ? 3 : tile.road ? 2 :
                        tile.terrain === 'sand' ? 1 : tile.terrain === 'water' ? -1 : 0;
                    if (row[x] === index) continue;
                    row[x] = index;
                    if (index < 0) layer.removeTileAt(x, y);
                    else layer.putTileAt(index, x, y);
                    dirty = true;
                }
            }
            if (!dirty || waitingForPaint) return;
            waitingForPaint = true;
            engine.events.once(window.Phaser.Core.Events.POST_RENDER, () => {
                waitingForPaint = false;
                onReady();
                engine.loop.sleep?.();
            });
            if (!engine.loop.running) engine.loop.wake?.();
        }

        engine = createEngine(host, { width, height }, {
            preload() {
                for (const surface of surfaces) {
                    this.load.image(surface, `assets/art-staging/terrain/individual/terrain/${surface}_0.png`);
                }
            },
            create() {
                if (!surfaces.every(surface => this.textures.exists(surface))) {
                    engine.events.once(window.Phaser.Core.Events.POST_RENDER, () => engine.loop.sleep?.());
                    return;
                }
                const atlas = document.createElement('canvas');
                atlas.width = unit * surfaces.length;
                atlas.height = unit;
                const pixels = atlas.getContext('2d');
                pixels.imageSmoothingEnabled = false;
                surfaces.forEach((surface, index) => {
                    pixels.drawImage(this.textures.get(surface).getSourceImage(), index * unit, 0, unit, unit);
                });
                this.textures.addCanvas('farm-surface-atlas', atlas);
                const map = this.make.tilemap({ width: width / unit, height: height / unit, tileWidth: unit, tileHeight: unit });
                layer = map.createBlankLayer('farm-surfaces', map.addTilesetImage('farm-surface-atlas'), 0, 0);
                redraw();
                if (!waitingForPaint) {
                    engine.events.once(window.Phaser.Core.Events.POST_RENDER, () => engine.loop.sleep?.());
                }
            }
        }, true, true);
        if (!engine) return null;
        return {
            update(nextTiles, firstColumn) {
                tiles = nextTiles;
                west = firstColumn;
                redraw();
            }
        };
    }

    window.CaravanPhaser = { createTerrain, createWalker, createFarmTerrain };
})();
