'use strict';
// 3D-просмотр скина Minecraft на CSS 3D (без WebGL и сторонних библиотек).
// Модель собирается из «коробок» (голова, тело, руки, ноги) и второго слоя (шляпа, куртка, рукава, штаны).
// Поддерживаются скины 64×64 и старые 64×32, руки classic (4 px) и slim (3 px). Мышью/пальцем можно вращать.
(() => {
  const TEX = 64;

  // Части модели: u,v — левый верхний угол развёртки; w,h,d — размер; x,y,z — центр в пикселях скина
  // (x вправо от зрителя, y вниз, z к зрителю; персонаж смотрит на зрителя, его правая рука — слева).
  function parts(slim, legacy) {
    const a = slim ? 3 : 4;
    const ax = 4 + a / 2;
    const list = [
      { n: 'head', u: 0, v: 0, w: 8, h: 8, d: 8, x: 0, y: -12, z: 0, o: { u: 32, v: 0, g: 0.5 } },
      { n: 'body', u: 16, v: 16, w: 8, h: 12, d: 4, x: 0, y: -2, z: 0, o: legacy ? null : { u: 16, v: 32, g: 0.25 } },
      { n: 'rarm', u: 40, v: 16, w: a, h: 12, d: 4, x: -ax, y: -2, z: 0, o: legacy ? null : { u: 40, v: 32, g: 0.25 }, limb: 'arm' },
      { n: 'larm', u: 32, v: 48, w: a, h: 12, d: 4, x: ax, y: -2, z: 0, o: legacy ? null : { u: 48, v: 48, g: 0.25 }, limb: 'arm', mirrorOf: legacy ? { u: 40, v: 16 } : null },
      { n: 'rleg', u: 0, v: 16, w: 4, h: 12, d: 4, x: -2, y: 10, z: 0, o: legacy ? null : { u: 0, v: 32, g: 0.25 }, limb: 'leg' },
      { n: 'lleg', u: 16, v: 48, w: 4, h: 12, d: 4, x: 2, y: 10, z: 0, o: legacy ? null : { u: 0, v: 48, g: 0.25 }, limb: 'leg', mirrorOf: legacy ? { u: 0, v: 16 } : null },
    ];
    return list;
  }

  // Прямоугольники граней в развёртке Minecraft
  function rects(u, v, w, h, d) {
    return {
      top: [u + d, v, w, d],
      bottom: [u + d + w, v, w, d],
      right: [u, v + d, d, h], // правый бок персонажа (слева от зрителя)
      front: [u + d, v + d, w, h],
      left: [u + d + w, v + d, d, h],
      back: [u + 2 * d + w, v + d, w, h],
    };
  }

  function crop(src, r, flipX, flipY) {
    const c = document.createElement('canvas');
    c.width = r[2];
    c.height = r[3];
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.save();
    g.translate(flipX ? r[2] : 0, flipY ? r[3] : 0);
    g.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    g.drawImage(src, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]);
    g.restore();
    // полностью прозрачная грань (пустой второй слой) не нужна
    const px = g.getImageData(0, 0, r[2], r[3]).data;
    let any = false;
    for (let i = 3; i < px.length; i += 4) if (px[i]) { any = true; break; }
    return any ? c.toDataURL() : null;
  }

  function face(url, fw, fh, transform) {
    const el = document.createElement('div');
    el.className = 's3-face';
    el.style.width = fw + 'px';
    el.style.height = fh + 'px';
    el.style.marginLeft = -fw / 2 + 'px';
    el.style.marginTop = -fh / 2 + 'px';
    el.style.backgroundImage = `url("${url}")`;
    el.style.transform = transform;
    return el;
  }

  /** Коробка из 6 граней. faces — data-URL граней (могут быть null). */
  function box(urls, w, h, d, S, x, y, z, cls) {
    const b = document.createElement('div');
    b.className = 's3-box' + (cls ? ' ' + cls : '');
    b.style.transform = `translate3d(${x * S}px, ${y * S}px, ${z * S}px)`;
    const W = w * S, H = h * S, D = d * S;
    const add = (url, fw, fh, t) => { if (url) b.append(face(url, fw, fh, t)); };
    add(urls.front, W, H, `translateZ(${D / 2}px)`);
    add(urls.back, W, H, `rotateY(180deg) translateZ(${D / 2}px)`);
    add(urls.right, D, H, `rotateY(-90deg) translateZ(${W / 2}px)`);
    add(urls.left, D, H, `rotateY(90deg) translateZ(${W / 2}px)`);
    add(urls.top, W, D, `rotateX(90deg) translateZ(${H / 2}px)`);
    add(urls.bottom, W, D, `rotateX(-90deg) translateZ(${H / 2}px)`);
    return b;
  }

  function faceUrls(tex, u, v, w, h, d, mirror) {
    const r = rects(u, v, w, h, d);
    if (!mirror) {
      return {
        top: crop(tex, r.top), bottom: crop(tex, r.bottom, false, true), right: crop(tex, r.right), front: crop(tex, r.front),
        left: crop(tex, r.left), back: crop(tex, r.back),
      };
    }
    // Зеркальная копия (старые скины 64×32: левые руки/ноги = отражённые правые)
    return {
      top: crop(tex, r.top, true), bottom: crop(tex, r.bottom, true, true), right: crop(tex, r.left, true), front: crop(tex, r.front, true),
      left: crop(tex, r.right, true), back: crop(tex, r.back, true),
    };
  }

  // Готовые грани кэшируются: повторный показ того же скина не режет текстуру заново.
  const faceCache = new Map();
  function facesFor(img, url, variant) {
    const key = variant + '|' + url;
    if (faceCache.has(key)) return faceCache.get(key);
    const tex = document.createElement('canvas');
    tex.width = TEX;
    tex.height = TEX;
    const g = tex.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0);
    const legacy = img.height < 64;
    const out = [];
    for (const p of parts(variant === 'slim', legacy)) {
      const src = p.mirrorOf || p;
      out.push({ p, base: faceUrls(tex, src.u, src.v, p.w, p.h, p.d, !!p.mirrorOf), over: p.o ? faceUrls(tex, p.o.u, p.o.v, p.w, p.h, p.d, false) : null });
    }
    if (faceCache.size > 60) faceCache.delete(faceCache.keys().next().value);
    faceCache.set(key, out);
    return out;
  }

  /** Грани плаща (текстура 64×32 или крупнее — масштаб считаем от ширины). */
  const capeCache = new Map();
  function capeFaces(img, url) {
    if (capeCache.has(url)) return capeCache.get(url);
    const k = img.width / 64;
    const tex = document.createElement('canvas');
    tex.width = img.width;
    tex.height = img.height;
    const g = tex.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0);
    const r = rects(0, 0, 10, 16, 1);
    const sc = (a) => a.map((v) => Math.round(v * k));
    const out = {};
    for (const side of Object.keys(r)) out[side] = crop(tex, sc(r[side]), false, side === 'bottom');
    if (capeCache.size > 30) capeCache.delete(capeCache.keys().next().value);
    capeCache.set(url, out);
    return out;
  }

  function addCape(model, faces, S) {
    // плащ висит за спиной: развёрнут лицевой (рисованной) стороной назад
    const b = box(faces, 10, 16, 1, S, 0, 0, -2.6, 's3-cape');
    b.style.transform += ' rotateY(180deg)';
    model.append(b);
  }

  function build(model, img, variant, S, url, cape) {
    model.replaceChildren();
    if (cape) addCape(model, cape, S);
    for (const { p, base, over } of facesFor(img, url, variant)) {
      model.append(box(base, p.w, p.h, p.d, S, p.x, p.y, p.z, 's3-' + p.n));
      if (over) {
        const g = p.o.g;
        model.append(box(over, p.w + 2 * g, p.h + 2 * g, p.d + 2 * g, S, p.x, p.y, p.z, 's3-over'));
      }
    }
  }

  /**
   * Создаёт просмотрщик. opts: { size: высота в px, interactive, autoRotate, yaw, pitch }.
   * Возвращает элемент с методом setSkin(dataUrl, variant).
   */
  function create(opts = {}) {
    const size = opts.size || 260;
    const S = size / 40; // модель 32 px высотой + запас
    const root = document.createElement('div');
    root.className = 's3-view' + (opts.interactive ? ' s3-interactive' : '');
    root.style.width = Math.round(size * 0.6) + 'px';
    root.style.height = size + 'px';
    const stage = document.createElement('div');
    stage.className = 's3-stage';
    const model = document.createElement('div');
    model.className = 's3-model';
    stage.append(model);
    root.append(stage);

    let yaw = opts.yaw != null ? opts.yaw : -28;
    let pitch = opts.pitch != null ? opts.pitch : -8;
    let spin = !!opts.autoRotate;
    let raf = 0;
    let last = 0;
    const apply = () => { model.style.transform = `rotateX(${pitch}deg) rotateY(${yaw}deg)`; };
    apply();

    const tick = (t) => {
      raf = 0;
      if (!spin || !root.isConnected) return;
      if (document.hidden) { raf = requestAnimationFrame(tick); return; } // в свёрнутом окне не тратим ресурсы
      if (last) yaw += (t - last) * 0.025;
      last = t;
      apply();
      raf = requestAnimationFrame(tick);
    };
    const startSpin = () => { if (spin && !raf && typeof requestAnimationFrame === 'function') { last = 0; raf = requestAnimationFrame(tick); } };

    if (opts.interactive) {
      let drag = null;
      root.addEventListener('pointerdown', (e) => {
        drag = { x: e.clientX, y: e.clientY, yaw, pitch };
        spin = false;
        root.setPointerCapture && root.setPointerCapture(e.pointerId);
        root.classList.add('s3-drag');
      });
      root.addEventListener('pointermove', (e) => {
        if (!drag) return;
        yaw = drag.yaw + (e.clientX - drag.x) * 0.6;
        pitch = Math.max(-60, Math.min(60, drag.pitch - (e.clientY - drag.y) * 0.4));
        apply();
      });
      const end = () => { drag = null; root.classList.remove('s3-drag'); };
      root.addEventListener('pointerup', end);
      root.addEventListener('pointercancel', end);
      root.addEventListener('dblclick', () => { yaw = -28; pitch = -8; apply(); });
    }

    let skinUrl = null;
    let skinVariant = 'classic';
    let capeFacesNow = null;
    const rebuild = (img) => { build(model, img, skinVariant, S, skinUrl, capeFacesNow); startSpin(); };
    root.setSkin = (url, variant) => {
      if (!url || typeof Image === 'undefined') return;
      skinUrl = url;
      skinVariant = variant;
      if (faceCache.has(variant + '|' + url)) return rebuild(null); // уже разрезан — собираем сразу, без загрузки картинки
      const img = new Image();
      img.onload = () => { if (skinUrl === url) rebuild(img); };
      img.src = url;
    };
    /** Плащ на модели (data-URL текстуры) или null — снять. */
    root.setCape = (url) => {
      if (typeof Image === 'undefined') return;
      if (!url) { capeFacesNow = null; if (skinUrl) root.setSkin(skinUrl, skinVariant); return; }
      const img = new Image();
      img.onload = () => {
        capeFacesNow = capeFaces(img, url);
        if (skinUrl) root.setSkin(skinUrl, skinVariant);
      };
      img.src = url;
    };
    if (opts.src) root.setSkin(opts.src, opts.variant);
    if (opts.cape) root.setCape(opts.cape);
    return root;
  }

  window.Skin3D = { create, parts, rects };
})();
