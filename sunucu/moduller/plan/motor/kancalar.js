// @ts-check
/* ---------- Planlama sayfasının motor kancaları (Soru 357 a) ----------
   Planlama sayfası motoru yalın koşturmaz: plan TL amacı, fason kararı, bekleme maliyeti, malzeme ve fason terminleri, belli olmayan
   malzeme (1650 4 c), yıllık hedef, montaj bağı, partide ayar sıfırlama, ayarı parça gelmeden yapma ve örtüşme motorun işlevlerini sarar;
   aynı kod sayfanın işçisine de verilir (cerceve/planlama/parca: zu-yan-sayfalar TL_ISCI, zv-termin, zz-karar-1650, zz3, zz9, zz12, zz13,
   zz15, zz16, zz18, zz20; sıra işçidekidir). Değerlendirme ucu bu dosyayı motorun ardından yükler; parçalar burada olduğu gibidir.
   Aramanın sabit adımlı saati (zz-karar-1650 saatSabitle, zz8 saatAdimi) değerlendirme betiğindedir (457 1-3 b). */

function tlToplam(e) { const k = TL_AMAC.kT || 1; return (e.lex[0] * TL_AMAC.birim + e.lex[1] * TL_AMAC.birim * TL_AMAC.risk) * k + e.lex[4] + (e.lex[2] || 0) * (TL_AMAC.chgTL || 0); }
/* müdürün fason kararı: kabul edilen iş yalnız talaş fasonunda, reddedilen yalnız tezgâhta yapılabilir */
/** @param {Derleme} [cx] @param {MotorDurumu} [st] */
function fasonKararUygula(cx, st) {
  const k = st && st.D && st.D.fasonKarar; if (!k) return;
  for (const o of cx.ops) { const x = k[o.id]; if (!x || !o.c.some(c => c.opt)) continue;
    fasonZorla(o, x.karar === 'kabul');
    /* sonraki karar önceki kilidi ve tezgâh isteğini geçersiz kılar: kilit eski tezgâhı gösteriyorsa iş hiç yerleşemezdi */
    for (const t of [st.locks, st.pref]) { const y = t && t[o.id]; if (y && !o.c.some(c => c.m === (y.m || y))) delete t[o.id]; } }
}
/* zorlanan talaş fasonu rotadaki fason adımı gibi tek seçenek olur: motor isteğe bağlı fasonu ancak tezgâh seçeneğinin yanında yerleştirir */
function fasonZorla(o, disari) {
  const l = disari ? o.c.filter(c => c.opt).map(c => ({ m: c.m, fas: 1 })) : o.c.filter(c => !c.opt); if (!l.length) return;
  o.cTum = o.cTum || o.c; o.c = l;
}
/* ---------- Erken sevk kabul eden sipariş (değerlendirme 16:55, 1D) ----------
   Vade varsayılan olarak terminde başlar (16:50, 3 b). Erken sevki kabul eden müşterinin siparişinde vade üretim bitince başlar:
   erken biten işin parası erken gelir. Bayrak sipariştedir; varsayılan hayır. */
/* bekleme maliyeti plandan, üç yerde: malzemenin hazır olmasından ilk adıma, adımlar arası (öncülün bitişinden adımın başlamasına),
   son adımdan termine (mamul). Bekleyen değer = malzeme + o ana kadar biten adımların maliyeti (dağıtılmış bekleme gideri faizlenmez).
   Finansman ve bozulma bu değer üstünden, alan ve elleçleme palet sayısından. Elleçleme yalnız bekleme eşiği aşınca (ara stoka inip geri alınınca).
   Palet sayısı yukarı yuvarlanır: yarım palet de bütün palet yeri kaplar. */
/** @param {any} [plan] @param {MotorDurumu} [st] @param {Derleme} [cx] */
function wipHesap(plan, st, cx) {
  const P = st.wipP; const out = { tl: 0, fin: 0, alan: 0, ell: 0, risk: 0, tah: 0, saat: 0, J: {} }; if (!P) return out;
  const by = {}; for (const id in plan.ops) { const r = plan.ops[id]; (by[r.job] = by[r.job] || []).push(r); }
  const U0 = Object.fromEntries((st.D.urunler || []).map(u => [u.id, u]));
  for (const j in by) {
    const job = cx.jobs[j]; if (!job) continue; const u = U0[job.urun] || {};
    const pa = Math.ceil(job.adet / (+u.paletAdet || P.paletAdet)); const m2 = +(u.paletM2 ?? P.paletM2); const ts = +(u.tasimaSa ?? P.tasimaSa);
    const mr = cx.mat.res[j]; const mal = mr && mr.fiyat != null ? mr.fiyat : 0;
    const l = by[j].map(r => { let c = 0; if (r.fas) c = r.cost || 0; else { const M = cx.M[r.m]; if (M && M.ucret != null) c = r.run * (1 - (M.pay || 0)) * M.ucret + r.su * (M.ucret + (+cx.A.ayarciUcret || 0)); } return { r, c }; }).sort((a, b) => a.r.C - b.r.C);
    const deger = t => { let v = mal; for (const x of l) { if (x.r.C <= t + 1e-9) v += x.c; else break; } return v; };
    const z = { tl: 0, fin: 0, alan: 0, ell: 0, risk: 0, tah: 0, saat: 0, ilk: 0, ara: 0, son: 0 };
    const say = (W, V, yer) => { if (!(W > 0.25)) return; const g = W / 24;
      const fin = V * P.fin / 100 * g, risk = P.alfaAc ? V * P.alfa / 100 * g : 0, alan = P.alanAc ? pa * m2 * P.alan * g : 0, ell = P.ellAc && yer === 'ara' && W >= P.esik ? pa * ts * P.loj : 0;
      z.fin += fin; z.risk += risk; z.alan += alan; z.ell += ell; z.saat += W; z[yer] += fin + risk + alan + ell; };
    const hazir = Math.max(st.now, mr && isFinite(mr.ready) ? mr.ready : st.now);
    for (const x of l) { const o = cx.byId[x.r.id]; if (!o || x.r.done) continue;
      if (!o.pr.length) { if (mal > 0) say(x.r.S - hazir, mal, 'ilk'); continue; }
      let cp = -Infinity; for (const [p] of o.pr) { const q = plan.ops[p]; if (q) cp = Math.max(cp, q.C); } if (!isFinite(cp)) continue;
      say(x.r.S - Math.max(cp, st.now), deger(cp), 'ara'); }
    /* vade üretim bitince başlıyorsa erken biten iş beklemez, parası erken gelir: termine kalan gün kadar tahsilat finansmanı kazanılır.
       Geç biten işin geç tahsilatı gecikme bedelinin finansman payındadır, burada ikinci kez sayılmaz. */
    if (job.due != null && l.length === job.ops.length) { const C = l[l.length - 1].r.C;
      const vb = P.erken && P.erken[j] ? 'bitis' : P.vadeBas;
      if (vb === 'termin') say(job.due - Math.max(C, st.now), deger(C), 'son');
      else if (job.gelir != null && job.due > C + 0.25) z.tah = -(+job.gelir) * P.fin / 100 * (job.due - Math.max(C, st.now)) / 24; }
    z.tl = z.fin + z.risk + z.alan + z.ell + z.tah; out.J[j] = z; for (const k of ['tl', 'fin', 'alan', 'ell', 'risk', 'tah', 'saat']) out[k] += z[k];
  }
  return out;
}
function tlAmacUygula() {
  if (self.__tlAmac) return; self.__tlAmac = 1;
  const c0 = cmpEv, w0 = lexWhy, k0 = compile, e0 = evaluate; const CX = new WeakMap();
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  evaluate = function (plan, st, ref, fast) {
    const e = e0(plan, st, ref, fast);
    if (st && st.wipP && st.wipP.ac) { const cx = plan.cx || CX.get(st) || compile(st); const w = wipHesap(plan, st, cx); e.wip = w; e.tl += w.tl; e.lex[4] += w.tl; }
    return e;
  };
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  cmpEv = function (a, b) {
    if (!TL_AMAC.ac) return c0(a, b);
    const d = tlToplam(b) - tlToplam(a); if (Math.abs(d) > 1) return d > 0 ? 1 : -1;
    for (const i of [2, 3]) { const x = b.lex[i] - a.lex[i]; if (Math.abs(x) > LEX_EPS[i]) return x > 0 ? 1 : -1; }
    return 0;
  };
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  lexWhy = function (a, b) {
    if (!TL_AMAC.ac) return w0(a, b);
    if (Math.abs(tlToplam(b) - tlToplam(a)) > 1) return 0;
    for (const i of [2, 3]) if (Math.abs(b.lex[i] - a.lex[i]) > LEX_EPS[i]) return i;
    return -1;
  };
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  compile = function (st) { const cx = k0(st); fasonKararUygula(cx, st); if (st && typeof st === 'object') CX.set(st, cx); return cx; };
  /* talaşlı fason fiyatı işin tezgâh süresinden çıkar; fasona zorlanan işte tezgâh seçenekleri kaldırıldığı için süre tam listeden alınır */
  const f0 = tFason;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  tFason = function (o, c, cx, ctx, b) { const r = f0(o, c, cx, ctx, b); if (r && r.cost == null && o.cTum && o.cTum.some(x => x.opt && x.m === c.m)) { const f = cx.FS[c.m.slice(1)]; const h = Math.min(...o.cTum.filter(x => !x.fas).map(x => x.run), Infinity); if (f && isFinite(h) && f.saatFiyat != null) r.cost = h * f.saatFiyat; } return r; };
}
tlAmacUygula();
/* 4381 a: taban gün adımındır (işlemin günü); firmanın senaryo gecikmesi (ekGun) donusGunu'nde */
const tmSureFas = (f, adet, A, c) => (donusGunu(c, f, FASON_VARSAYILAN_GUN) * (f && f.terminKat != null ? +f.terminKat : A.katFas) + (f && f.terminEk != null ? +f.terminEk : A.ekFas) * adet / 100) * 24;
/* motora bağlanan kısım (ana iş parçacığı ve işçi): genel gider her tezgâh saatine yük olarak, termin uyarıları, fason dönüşü */
/* 3330 a, 5186: açık siparişin firma tarihi dönüştür. Parça o saatte daha çıkmamışsa tarih tutamaz: dönüş fasonun kendi süresiyle hesaplanır,
   uyarı verilir. Firmadaki parça o gün içinde de dönebilir: tarih ancak gün bitince geçmiş sayılır. */
const siparisDonusu = (st, id, S) => {
  const fs = st.fasonSiparis, T = fs && fs[id] ? parseT(st.D, fs[id]) : null, firmada = st.fasonGidis != null && st.fasonGidis[id] != null;
  const tutar = T != null && (T >= S + 1 || (firmada && st.now < (Math.floor(T / 24) + 1) * 24));
  return { T: tutar ? T : null, yetismez: T != null && !tutar };
};
/* 5186: elle girilen dönüş termini, sipariş günü tutmadığında ve kendisi tutuyorsa */
const elleDonusu = (st, id, S) => { const k = st.D.fasonTermin && st.D.fasonTermin[id], T = k ? parseT(st.D, k) : null; return T != null && T >= S + 1 ? T : null; };
function terminUygula() {
  if (self.__tmU) return; self.__tmU = 1;
  const e0 = evaluate;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  evaluate = function (plan, st, ref, fast) {
    const e = e0(plan, st, ref, fast); if (!st) return e;
    if (st.ggP > 0) { let h = 0; for (const id in plan.ops) { const r = plan.ops[id]; if (!r.fas) h += (+r.run || 0) + (+r.su || 0); } const g = h * st.ggP; e.gg = g; e.tl += g; e.lex[4] += g; }
    if (!fast && e.warn) {
      /* 554 a: termini beklenen satırdan malzeme alan her işe uyarı; plan işi kaydırmaz */
      const cx = plan.cx || compile(st); const D = st.D;
      for (const x of cx.mat.po) { const p = D.satinalma[x.i]; if (!p || !p.tb || x.soz == null) continue;
        for (const j of new Set(x.jobs.map(u => u.j))) e.warn.push({ t: 'Termin bekleniyor', j, gelis: x.soz, kod: p.kod, txt: `${j}: ${p.kod} için Satın Alma termini bekleniyor; malzeme olması gereken ${fmtDT(D, x.soz)} tarihinde gelmiş sayıldı.` }); }
      for (const w of st.tmUyari || []) e.warn.push(w);
      /* 3355 a: firması belirlenmemiş fason adım yerleşir; uyarı listesinde adım başına not */
      for (const id in plan.ops) { const r = plan.ops[id]; if (!r || r.m !== '@~belirsiz') continue;
        e.warn.push({ t: 'Firma belirlenmedi', j: r.job, fason: id, txt: `${id}: fason firması belirlenmedi; ${fasonSureMetni(r)} planlandı. Firma rotada ya da satın alma siparişinde seçilince kesinleşir.` }); }
      for (const id in st.fasonSiparis || {}) { const r = plan.ops[id]; if (!r || !r.fas || r.done || !siparisDonusu(st, id, r.S).yetismez) continue;
        e.warn.push({ t: 'Dönüş günü yetişmiyor', j: r.job, fason: id, txt: `${id}: siparişteki dönüş günü (${fmtDT(D, parseT(D, st.fasonSiparis[id]))}) yetişmiyor; ${elleDonusu(st, id, r.S) != null ? 'elle girilen günle' : 'fasonun kendi süresiyle'} ${fmtDT(D, r.C)} dönecek sayıldı.` }); } }
    return e;
  };
  const f0 = tFason;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  tFason = function (o, c, cx, ctx, b) {
    const r = f0(o, c, cx, ctx, b); const A = cx.st.tmP; if (!r || !A) return r;
    /* 3330 a: açık siparişin firma tarihi her fasoncuda (hemen çıkan dahil) mutlak dönüştür ve elle girilen dönüş termininin önündedir */
    const D = cx.st.D, { T: Ts, yetismez } = siparisDonusu(cx.st, o.id, r.S);
    if (cx.FS[c.m.slice(1)].hemen && Ts == null) return r;
    const k = D.fasonTermin && D.fasonTermin[o.id], T = Ts != null ? Ts : yetismez ? elleDonusu(cx.st, o.id, r.S) : k ? parseT(D, k) : null;
    const sure = tmSureFas(cx.FS[c.m.slice(1)], o.adet, A, c);
    const C = T != null ? Math.max(r.S + 1, T) : c.gidis != null ? gidistenDonus(r.S, sure, c, cx.st.now) : r.S + sure;
    r.C = r.lot1 = C; r.run = C - r.S; if (r.gk && T != null) r.gk = Ts != null ? 'siparis' : 'termin'; return r;
  };
}
terminUygula();
/* ana iş parçacığı ve işçi: belli olmayan gelişte malzeme hazır sayılır (iş başlar), uyarı motorun malzeme uyarısıyla aynı metinle verilir */
function matKarmaUygula() {
  /** @type {(...a: any[]) => any} */
  const c0 = compile;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  compile = function (st, ...a) {
    const cx = c0(st, ...a);
    /* 533 a: Satın Alma termini belli gelişdir (1650 4 c, sert); termini beklenen satır (tb) motorda zaten bekletmez */
    if (st && st.w && st.w.matKarma && cx && cx.mat) for (const j in cx.mat.res) { const r = cx.mat.res[j];
      const belli = r.det.every(d => !d.eksikQ && d.use.every(u => { const p = u.k === 'sa' ? (st.D.satinalma || [])[u.i] || {} : null; return !p || !p.tm || p.tm === 'sa-termin' || !!p.saTermin || !!p.tb; }));
      if (!belli && r.ready > st.now) { r.readyU = r.ready; r.ready = st.now; r.opU = { ...r.op }; for (const id in r.op) if (r.op[id] > st.now) r.op[id] = st.now; } }
    /* tezgâh seçimi TL ile: motorun puanı (1−α)·bitiş·1000 + α·maliyet + λ; α ve λ, bir saatin değeri siparişlerin ortanca gecikme bedeli (× denge katsayısı)
       ve tezgâh değiştirmenin bedeli ortanca ayar maliyeti olacak biçimde seçilir: puan ÷ α = saat değeri·bitiş + maliyet + değişim bedeli (TL) */
    if (st && st.w && !st.w.tezgahEski && st.tlAmac && st.tlAmac.ac && cx && cx.jobs) {
      const orta = l => { const a = l.filter(x => x > 0 && isFinite(x)).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : null; };
      const bl = Object.values(cx.jobs).map(j => isAgirligi(j) * (st.tlAmac.birim || 5) * (st.tlAmac.kT || 1)); const V = bl.length ? bl.reduce((x, y) => x + y, 0) / bl.length : null;
      const ucr = orta(Object.values(cx.M).map(M => +M.ucret)); const ay = +(cx.A && cx.A.ayarciUcret) || 0;
      const su = orta(cx.ops.map(o => Math.min(...o.c.filter(c => !c.fas).map(c => c.su)))); 
      const chg = st.w.chgTezgah != null ? +st.w.chgTezgah : su != null && ucr != null ? su * (ucr + ay) : null;
      if (V != null) { st.w.alpha = 1000 / (1000 + V); if (chg != null) st.w.lam = chg * st.w.alpha; st.w.tezgahTL = { V, chg }; }
    }
    return cx;
  };
  const e0 = evaluate;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  evaluate = function (plan, st, ref, fast) {
    const e = e0(plan, st, ref, fast);
    if (fast || !st || !st.w || !st.w.matKarma || !e.warn) return e;
    const cx = plan.cx || compile(st);
    /* 1473 a: malzemeyi tüketen adım (opU) malzemenin tahmini gelişinden önce başlıyorsa siparişte bir kez, en erken böyle adımla uyarılır */
    for (const j in cx.mat.res) { const m = cx.mat.res[j]; if (m.readyU == null || !m.opU) continue; let S = null, T = null;
      for (const id in m.opU) { const r = plan.ops[id]; if (!r || (r.pin && !(r.kilit && !r.act && !r.done)) || r.S >= m.opU[id] - 1e-9) continue; if (S == null || r.S < S) { S = r.S; T = m.opU[id]; } }
      if (S == null) continue;
      e.warn.push({ t: 'malzeme', j, txt: isFinite(T) ? `${j}: malzeme tahminen ${fmtDT(cx.D, T)} geliyor, iş ${fmtDT(cx.D, S)} başlıyor` : `${j}: malzeme eksik (stok ve sipariş yetmiyor), iş ${fmtDT(cx.D, S)} başlıyor` }); }
    return e;
  };
}
matKarmaUygula();
function hedefUygula() {
  if (self.__yHedef) return; self.__yHedef = 1;
  /** @type {(...a: any[]) => any} */
  const c0 = compile;
  /** @this {unknown} */
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  compile = function (st) {
    const cx = c0.apply(this, /** @type {any} */ (arguments)); const H = st && st.yHedef; if (!H || !cx || !cx.jobs) return cx;
    const aileler = {}; for (const [aile, t, k] of H.hedef) (aileler[aile] = aileler[aile] || []).push([t, k]);
    for (const aile in aileler) { const l = aileler[aile].sort((a, b) => a[0] - b[0]);
      const isler = Object.keys(H.isler).filter(j => H.isler[j][0] === aile && cx.jobs[j]).sort((a, b) => (cx.jobs[a].due ?? 1e9) - (cx.jobs[b].due ?? 1e9));
      let top = 0, i = 0;
      for (const j of isler) { top += H.isler[j][1]; while (i < l.length && l[i][1] < top - H.isler[j][1] + 1e-9) i++; if (i >= l.length) break;
        const jo = cx.jobs[j]; const t = l[i][0]; const d = jo.dueB == null ? jo.due : jo.dueB; if (d == null || t < d) { jo.dueB = t; jo.yHedef = t; } } }
    return cx;
  };
}
hedefUygula();
function montajUygula() {
  if (self.__mtBag) return; self.__mtBag = 1;
  /** @type {(...a: any[]) => any} */
  const c0 = compile;
  /** @this {unknown} */
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  compile = function (st) {
    const cx = c0.apply(this, /** @type {any} */ (arguments)); const B = st && st.montaj; if (!B || !cx || !cx.jobs) return cx;
    const kok = id => String(id).split('/')[0]; const no = id => { const i = id.indexOf('/'); return i < 0 ? 0 : +id.slice(i + 1); };
    const gr = {}; for (const jid in cx.jobs) (gr[kok(jid)] = gr[kok(jid)] || []).push(jid);
    for (const g in gr) gr[g].sort((a, b) => no(a) - no(b));
    const aralik = l => { let a = 0; return l.map(j => { const n = +cx.jobs[j].adet || 0; const r = [j, a, a + n]; a += n; return r; }); };
    const son = jid => { const ic = new Set(cx.jobs[jid].ops.map(o => o.id)); return cx.jobs[jid].ops.filter(o => !(cx.succ[o.id] || []).some(([s]) => ic.has(s))).map(o => o.id); };
    for (const ck of Object.keys(B).sort((a, b) => B[a].derin - B[b].derin)) {
      const b = B[ck]; const ust = gr[b.ust], alt = gr[ck]; if (!ust || !alt) continue;
      const A2 = aralik(alt);
      for (const [pj, , e] of aralik(ust)) {
        const op = cx.byId[pj + '.' + b.adim]; if (!op) continue; const gerek = e * b.birim;
        const bek = A2.filter(([, ca]) => ca < gerek - 1e-9);
        for (const [cj] of bek) for (const sid of son(cj)) bagEkle(cx, pj + '.' + b.adim, sid);
        const pjob = cx.jobs[pj]; const d = pjob.dueB == null ? pjob.due : pjob.dueB; if (d == null) continue;
        let kuyruk = 0; const gor = new Set(); const yig = [op.id];
        while (yig.length) { const id = yig.pop(); if (gor.has(id)) continue; gor.add(id); const o = cx.byId[id]; const m = o.c.filter(c => !c.fas);
          kuyruk += m.length ? Math.min(...m.map(c => (c.run || 0) + (c.su || 0))) : 24;
          for (const [s] of cx.succ[id] || []) if (cx.byId[s] && cx.byId[s].job === pj) yig.push(s); }
        const t = d - kuyruk;
        for (const [cj] of bek) { const cjob = cx.jobs[cj]; if (cjob.dueB == null || t < cjob.dueB) { cjob.dueB = t; cjob.mtTermin = t; } }
      }
    }
    return cx;
  };
}
montajUygula();
/* ---------- Kol bağı (3512) ----------
   Adım ortasından bölünen parti (st.kol: parti -> { once, onceUst, sonra, sonraUst }; girdi.js tmiBitenler) yalnız kendi adımlarını işler.
   Ayrıldığı yerden önceki adımı (once) üst emir partinin adediyle birlikte yapar: partinin ilk adımı onu bekler. Parti katıldığı adımda
   (sonra) üst emre döner: üst emrin o adımı partinin son adımını bekler. Bağ kurulmazsa parti, parçası henüz gelmeden başlar. Ölçümde üst
   emir ya da parti partilere bölünmüşse ("emir/1") bağ her partiye kurulur. */
function kolBagiUygula() {
  if (self.__kolBag) return; self.__kolBag = 1;
  /** @type {(...a: any[]) => any} */
  const c0 = compile;
  /** @this {unknown} */
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  compile = function (st) {
    const cx = c0.apply(this, /** @type {any} */ (arguments)); const K = st && st.kol; if (!K || !cx || !cx.jobs) return cx;
    const kok = id => String(id).split('/')[0];
    const gr = {}; for (const jid in cx.jobs) (gr[kok(jid)] = gr[kok(jid)] || []).push(jid);
    const icinde = j => new Set(cx.jobs[j].ops.map(o => o.id));
    const ilk = j => { const ic = icinde(j); return cx.jobs[j].ops.filter(o => !o.pr.some(([p]) => ic.has(p))); };
    const son = j => { const ic = icinde(j); return cx.jobs[j].ops.filter(o => !(cx.succ[o.id] || []).some(([s]) => ic.has(s))); };
    /* 4375 a: bağ engine.js bagEkle ile: üstün ayrılma adımının beklemesi (bitmişse kalanı) beklenir, bölünen adımın payları bağlanır */
    for (const ck in K) {
      const b = K[ck];
      for (const cj of gr[ck] || []) {
        if (b.once != null) for (const pj of gr[b.onceUst] || []) for (const a of ilk(cj)) bagEkle(cx, a.id, pj + '.' + b.once);
        if (b.sonra != null) for (const pj of gr[b.sonraUst] || []) for (const p of son(cj)) bagEkle(cx, pj + '.' + b.sonra, p.id);
      }
    }
    return cx;
  };
}
kolBagiUygula();
/* ---------- Bölünen partide ayar sıfırlama ----------
   Tezgâhta bir önceki iş aynı iş emrinin aynı adımının başka partisiyse bağlama ve takım sökülmemiştir; ayar ve ilk parça onayı
   yeniden yapılmaz. Arada tezgâhın boş beklemesi ayarı bozmaz, araya başka iş girerse ayar ödenir. Motor yerleştirmeyi tezgâh
   boşaldıktan sonra yaptığı için tezgâhın son işi, zamanda bir önceki iştir. Parti kökü ilk "/" öncesidir (SP-116/2 -> SP-116). */
function ayarSifirKur() {
  if (self.__aySif) return; self.__aySif = 1;
  const eski = tMach;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  tMach = function (o, c, cx, ctx, b, fast) {
    const L = !self.__aySifKapali && c.su > 0 && ctx.lastId && ctx.lastId[c.m];
    if (L) { const i = L.lastIndexOf('.'), lj = L.slice(0, i);
      if (L.slice(i + 1) === o.k && lj !== o.job && lj.split('/')[0] === o.job.split('/')[0]) return eski({ ...o, aile: '', fai: false }, { ...c, su: 0 }, cx, ctx, b, fast); }
    return eski(o, c, cx, ctx, b, fast);
  };
}
ayarSifirKur();
/* ---------- Ayarı parça gelmeden yapma (parti bölme planı adım 3) ----------
   Motor adımın başlangıcını ayarın başlangıcı sayar ve onu öncül adımdan parça gelince başlatır (predBound). Sahada ayar,
   tezgâh boşsa parça gelmeden yapılır. Açıkken öncülden gelen sınır ayar bitişine (işlemeye başlama) uygulanır: ayar tezgâhın
   boşaldığı andan başlayabilir, işleme parçanın geliş anından önce başlamaz. Örtüşmeli bağın bitiş koşulu (bitiş >= öncül bitişi
   + taşıma + son transfer partisi) motorda zaten var ve değişmez. Malzeme, serbest bırakma, NC programı ve kilit sınırları ayarın
   başlangıcına uygulanmaya devam eder. Kapalıyken motorun davranışı aynen kalır. */
function ayarOneKur() {
  if (self.__ayOne) return; self.__ayOne = 1;
  const eskiPB = predBound, eskiTM = tMach, eskiTF = tFason;
  /* fasonda ayar yok: gönderim parçanın gelişinden önce olamaz */
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  tFason = function (o, c, cx, ctx, b) { return eskiTF(o, c, cx, ctx, b && b.gel != null ? { ...b, s: Math.max(b.s, b.gel) } : b); };
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  predBound = function (o, cx, ctx) {
    const b = eskiPB(o, cx, ctx); if (!b || !cx.st.ayariOneAl || !o.pr.length) return b;
    const st = cx.st, A = cx.A, P = ctx.P, j = cx.jobs[o.job], tas = +A.tasimaSaat || 0;
    let gel = -Infinity;
    for (const [pid, ty] of o.pr) { const p = P[pid]; if (!p) return b; gel = Math.max(gel, ty === 'o' && !p.fas ? p.lot1 + tas : p.C + (p.fas ? 0 : tas)); }
    let s = st.now; if (j.rel != null && j.rel > s) s = j.rel; if (!o.program && cx.progRel > s) s = cx.progRel;
    const lk = st.locks[o.id]; if (lk && lk.S > s) s = lk.S;
    if (gel <= s + 1e-9) return b;
    return { ...b, s, gel };
  };
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  tMach = function (o, c, cx, ctx, b, fast) {
    if (!b || b.gel == null) return eskiTM(o, c, cx, ctx, b, fast);
    let bb = { ...b, s: Math.max(b.s, b.gel - (c.su || 0) - (o.fai ? c.cyc || 0 : 0)) }, r = null;
    for (let i = 0; i < 12; i++) { r = eskiTM(o, c, cx, ctx, bb, fast); if (!r || r.Su >= b.gel - 1e-6) break; bb = { ...bb, s: bb.s + Math.max(b.gel - r.Su, 1e-3) }; }
    if (r && r.Su < b.gel - 1e-6) return eskiTM(o, c, cx, ctx, { ...b, s: b.gel }, fast);
    return r;
  };
}
ayarOneKur();
/* ---------- Örtüşmeyi otomatik açma (parti bölme planı adım 4) ----------
   Rotada "örtüşebilir" işaretli bağlar motorca örtüşmeye çevrilebilir; öteki bağlara (ısıl işlem, kalite onayı gibi) dokunulmaz.
   Açılan örtüşme iş emrinin kaydında tutulur (ortus), ürünün rotası değişmez; bölünen partiler kaydı kopyaladığı için kararı taşır.
   S.D.ortusAcik yalnız deneme sırasında geçici olarak kullanılır.
   Deneme: geciken iş emirleri sırayla, kısa aramayla örtüşmeli ve örtüşmesiz ölçülür; iş emrinin gecikmesi düşer ve plan TL'si
   artmazsa önerilir. Örtüşme ek ayar üretmez. Uygulamayı planlamacı yapar, geri alınabilir. */
function ortusUygula() {
  if (self.__orBag) return; self.__orBag = 1;
  const c0 = compile;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  compile = function (st) {
    const cx = c0(st); const A = st && st.D && st.D.ortusAcik;
    let deg = false;
    for (const o of cx.ops) { const j = cx.jobs[o.job]; if (!j || !(j.ortus || (A && (A[o.job] || A[o.job.split('/')[0]])))) continue;
      const u = (st.D.urunler || []).find(z => z.id === j.urun); const a = u && u.rota.find(x => x.k === o.k); if (!a || !a.ortusebilir) continue;
      // 4376 a: AQL lot kuralı olan kalite adımının ardılı lot kararını bekler; örtüşme o bağı açmaz (engine.js lotKarariBekler).
      o.pr = o.pr.map(([p, t]) => [p, t === 'b' && p.slice(0, p.lastIndexOf('.')) === o.job && !lotKarariBekler(st.D, p.split('~')[0]) ? 'o' : t]); deg = true; }
    if (deg) { const succ = {}; for (const o of cx.ops) for (const [p, t] of o.pr) (succ[p] = succ[p] || []).push([o.id, t]); cx.succ = succ; }
    return cx;
  };
}
ortusUygula();
/* ---------- Montajlı işte arama: yarı mamul zinciri de öne alınır ----------
   Yarı mamulün kendi termini yoktur, gecikmesi yalnız mamulün gecikmesinde görünür. Motorun yerel araması geciken işin
   yalnız kendi işlemlerini öne aldığı için montajı bekleten yarı mamul zincirine dokunmuyor, plan bu tuzaktan çıkamıyordu
   (mamul 141 sa gecikmede kalıyordu). Arama bitince geciken her mamulün yarı mamul işlemleri (ve kendi işlemleri) en erken
   başlayabilecekleri yere alınıp denenir; iyileşirse arama kalan süreyle sürer. İşçide de çalışır. */
function montajAramaKur() {
  if (self.__mtAra) return; self.__mtAra = 1;
  const l0 = lns;
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  lns = function (st, start, ref, opt = {}) {
    const L = l0(st, start, ref, opt); const B = st && st.montaj; if (!B || !L || !L.plan) return L;
    const t0 = Date.now(), ms = opt.ms || 1500;
    const cx = L.plan.cx || start.cx || compile(st);
    const free = opt.free != null ? !!opt.free : !ref, frz = free ? st.now : st.now + (st.w.dondurma || 0);
    const kok = id => String(id).split('/')[0];
    const cocuk = {}; for (const jid in cx.jobs) { const b = B[kok(jid)]; if (b) (cocuk[b.ust] = cocuk[b.ust] || []).push(jid); }
    const altlar = pk => { const out = [], y = [pk], g = new Set(); while (y.length) { const k = y.pop(); for (const c of cocuk[k] || []) { if (g.has(c)) continue; g.add(c); out.push(c); y.push(kok(c)); } } return out; };
    let cur = L.plan, E = L.e; const failN = (cur.fail || []).length; let iyi = 0;
    const gec = Object.keys(E.J).filter(j => E.J[j].T > 0 && cocuk[kok(j)] && cx.jobs[j])
      .sort((a, b) => E.J[b].T * isAgirligi(cx.jobs[b]) - E.J[a].T * isAgirligi(cx.jobs[a]));
    if (!gec.length) return L;
    const HT = lbHeadsTails(st, cx);
    const tasin = (jobs, pl) => { const mods = [];
      for (const j of jobs) for (const o of (cx.jobs[j] || { ops: [] }).ops) { const r = pl.ops[o.id];
        if (!r || r.act || r.done || (!free && r.pin) || r.S < frz - 1e-9 || st.locks[o.id]) continue;
        mods.push([o.id, r.m, Math.max(frz, HT.head[o.id] || frz)]); }
      return mods; };
    for (const pj of gec) {
      if (Date.now() - t0 > ms * 0.3) break;
      /* her yarı mamul dalı tek başına, mamulle birlikte ve hepsi birden denenir; hepsini birden öne almak çoğu zaman tezgâhları tıkar */
      const dallar = (cocuk[kok(pj)] || []).map(c => [c, ...altlar(kok(c))]);
      const secenek = [...dallar, ...dallar.map(d => [...d, pj]), [...altlar(kok(pj)), pj]];
      let en = null;
      for (const jobs of secenek) {
        if (Date.now() - t0 > ms * 0.3) break;
        const mods = tasin(jobs, cur); if (!mods.length) continue;
        const p = lnsDecode(st, cur, mods, cx, free); const e = evaluate(p, st, ref, true);
        if ((p.fail || []).length <= failN && (opt.maxChg == null || e.chg <= opt.maxChg) && cmpEv(e, en ? en.e : E) > 0) en = { p, e };
      }
      if (en) { slack(en.p, cx); cur = en.p; E = en.e; iyi++; }
    }
    if (!iyi) return L;
    const L2 = l0(st, cur, ref, { ...opt, ms: Math.max(60, ms * 0.3 - (Date.now() - t0)) });
    return { ...L2, e0: L.e0, dec: L.dec + L2.dec, acc: L.acc + L2.acc + iyi, log: L.log.concat([{ tur: 'montaj zinciri', id: gec[0] }], L2.log), ms: L.ms + Date.now() - t0 };
  };
}
montajAramaKur();
/* ---------- Büyük veride kayan pencereli arama ----------
   500 iş emri / 2.639 adımda bir plan çözümü yaklaşık 60 ms sürüyor; motorun yerel araması her adayı bütün planı baştan çözerek
   ölçtüğü için 10 saniyede yüz kadar aday deneyebiliyordu, üstelik baştan çözümün kendi sapması (aynı sırayla bile birkaç saatlik
   gecikme farkı) tek hamlenin kazancını yutuyor, arama 0-1 iyileşmede kalıyordu. Adım sayısı eşiği aşınca plan zaman pencerelerine
   bölünür: pencere başından önceki işlemler olduğu gibi sabit kalır (dondurma sınırı pencere başına çekilir), aday yalnız pencere
   başından sonrası yeniden çözülerek ölçülür, hamleler yalnız penceredeki işlemlere yapılır. Pencere zamanla ilerler, plan sonuna
   gelince başa döner; konum aynı çözüm içinde çağrılar arasında korunur. Saat bir tam çözüm kadar iş birikince okunur: işçinin sabit
   adımlı saati bir okumayı bir tam çözüm sayar, böylece süre seçimi ve "aynı girdi, aynı sonuç" korunur. Eşiğin altında motorun
   kendi araması birebir çalışır. İşçide de çalışır. */
/* eşik: örnek ve yerleşik veri setleri (en çok birkaç yüz adım) eşiğin çok altında; orada tam çözüm ucuz, davranış değişmesin */
var KP_ESIK = 1000;
function kayanPencereKur() {
  if (self.__kayanP) return; self.__kayanP = 1;
  const ESIK = KP_ESIK, PENCERE = 160, GRUP = 8, DOGRULA = 2;
  const l0 = lns; const KONUM = new WeakMap(), BAS = new WeakMap();
  // @ts-expect-error kanca motorun işlevini bilerek değiştirir (458 a)
  lns = function (st, start, ref, opt = {}) {
    const cx = (start && start.cx) || compile(st);
    if (!cx || !cx.ops || cx.ops.length < ESIK) return l0(st, start, ref, opt);
    return ara(st, start, ref, opt, cx);
  };
  function ara(st, start, ref, opt, cx) {
    const t0 = Date.now(), budget = opt.ms || 1500, maxChg = opt.maxChg == null ? Infinity : opt.maxChg;
    const R = rng(opt.seed || 17), free = opt.free != null ? !!opt.free : !ref, frz = free ? st.now : st.now + (st.w.dondurma || 0);
    const nTop = cx.ops.length;
    let cur = start, E = evaluate(cur, st, ref); const E0 = E, failN = (cur.fail || []).length;
    let dec = 0, acc = 0, is = 0, bitti = false; const log = [];
    const sure = () => { if (bitti) return true; if (is < 1) return false; is = 0; bitti = Date.now() - t0 > budget; return bitti; };
    let HT = BAS.get(cx); if (!HT) { HT = lbHeadsTails(st, cx); BAS.set(cx, HT); }
    /* Değerlendirme rota sırasını saymaz; kişinin kilitlediği adımın öncülünü kilidin sonrasına iten aday bedelsiz görünür ve onarılamaz.
       Böyle adımların sayısını artıran aday alınmaz. Elle kilit yoksa denetim hiç çalışmaz. */
    const elle = Object.keys(st.locks).filter(id => !st.locks[id].gecici);
    const ok = (p, e) => (p.fail || []).length <= failN && e.chg <= maxChg && (!elle.length || kilitliSiraIhlali(p, st, cx, elle) <= kilitliSiraIhlali(cur, st, cx, elle));
    const pw = j => isAgirligi(cx.jobs[j]);
    /* pencere çözümü işlemleri dondurulmuş diye işaretler; asıl dondurma sınırının ötesindekiler sonraki pencerelerde yine oynar */
    const temizle = p => { for (const id in p.ops) { const r = p.ops[id]; if (r.frz && !r.act && !r.done && (free || r.S >= frz - 1e-9)) { const q = { ...r }; delete q.pin; delete q.frz; p.ops[id] = q; } } return p; };
    const hareketli = r => r && !r.act && !r.done && (free || !r.pin) && !r.fas && r.S >= frz - 1e-9 && !st.locks[r.id];
    const sira = () => Object.values(cur.ops).filter(hareketli).sort((x, y) => x.S - y.S);
    let konum = KONUM.get(cx);
    /* çözümün ilk çağrısında motor gibi plan baştan çözülür, iyileştikçe tekrarlanır: yeni veriyle yeniden kurulan plan (ör. malzeme günü değişince) bu adımlarda toparlanır */
    if (konum == null) { konum = frz; for (let k = 0; k < 6 && !sure(); k++) { const p = lnsDecode(st, cur, [], cx, free), e = evaluate(p, st, ref); dec++; is += 1; const d = cmpEv(e, E); if (ok(p, e) && d >= 0) { slack(p, cx); cur = p; E = e; } if (d <= 0) break; } }
    let bosPencere = 0, nPencere = 1;
    while (!sure()) {
      const L = sira(); if (L.length < 2) break;
      nPencere = Math.max(1, Math.ceil(L.length / (PENCERE / 2)));
      let i0 = L.findIndex(r => r.S >= konum - 1e-9); if (i0 < 0 || i0 >= L.length - 1) { i0 = 0; }
      const a = Math.max(frz, L[i0].S), b = i0 + PENCERE < L.length ? L[i0 + PENCERE].S : Infinity;
      const sonra = i0 + PENCERE / 2 < L.length ? L[Math.floor(i0 + PENCERE / 2)].S - 1e-6 : frz;
      const stW = { ...st, w: { ...st.w, dondurma: a - st.now } };
      const nFrom = Object.values(cur.ops).filter(r => r.S >= a - 1e-9).length;
      const pay = 0.15 + 0.85 * nFrom / nTop;
      const icinde = r => hareketli(r) && r.S >= a - 1e-9 && r.S < b;
      const byM = {}; for (const r of Object.values(cur.ops)) if (!r.fas) (byM[r.m] = byM[r.m] || []).push(r); for (const m in byM) byM[m].sort((x, y) => x.S - y.S);
      /* hedef konumun anahtarı: tezgâh kuyruğunda hedef zamandan sonraki ilk işin hemen önü; pencere dışına taşmaz */
      const yer = (m, id, tgt) => { const q = (byM[m] || []).filter(z => z.id !== id); let i = q.findIndex(z => z.S >= tgt - 1e-9); if (i < 0) i = q.length;
        while (i > 0 && !icinde(q[i - 1]) && q[i - 1].S >= tgt) i--;
        const lo = i > 0 ? Math.max(q[i - 1].S, a) : a, hi = i < q.length ? q[i].S : lo + 48; return i < q.length ? Math.min(hi - 1e-3, Math.max(lo, tgt)) : Math.max(lo, tgt) + 1e-3; };
      const gruplar = [];
      const gec = Object.values(E.J).filter(x => x.T > 0 && cx.jobs[x.id]).sort((x, y) => y.T * pw(y.id) - x.T * pw(x.id));
      for (const J of gec) {
        const ops = cx.jobs[J.id].ops.map(o => cur.ops[o.id]).filter(icinde); if (!ops.length) continue;
        const g = [];
        for (const v of ['ayni', 'hizli']) { const mods = [];
          for (const r of ops) { const o = cx.byId[r.id]; let m = r.m;
            if (v === 'hizli') { const ms = o.c.filter(c => !c.fas && !c.opt && (!st.pref[o.id] || st.pref[o.id] === c.m)); if (ms.length) m = ms.reduce((x, y) => y.run + y.su < x.run + x.su ? y : x).m; }
            mods.push([r.id, m, yer(m, r.id, Math.max(a, HT.head[r.id] || a))]); }
          if (v === 'hizli' && mods.every((x, k) => x[1] === ops[k].m)) continue; g.push(mods); }
        /* tek işlem: kritik işlem tezgâh kuyruğunda bir-üç sıra öne alınır */
        for (const r of ops) { if (r.sl == null || r.sl > .5) continue; const q = (byM[r.m] || []).filter(z => z.id !== r.id); let p = q.findIndex(z => z.S > r.S); if (p < 0) p = q.length;
          for (let k = p - 1; k >= Math.max(0, p - 3); k--) { if (!icinde(q[k])) break; const lo = k > 0 ? Math.max(q[k - 1].S, a) : a; g.push([[r.id, r.m, (lo + q[k].S) / 2]]); } }
        gruplar.push({ tur: 'pencere zincir', id: J.id, g });
        if (gruplar.length >= GRUP) break;
      }
      /* gecikme olmasa da ayar ve maliyet için: penceredeki rastgele bir tezgâhta ardışık üç işlemin sırası */
      const msW = Object.keys(byM).filter(m => byM[m].filter(icinde).length >= 3);
      if (msW.length) { const m = msW[Math.floor(R.u() * msW.length)]; const q = byM[m].filter(icinde); const s0 = Math.floor(R.u() * (q.length - 2)); const w = q.slice(s0, s0 + 3); const k = w.map(r => r.S);
        const g = [[1, 0, 2], [0, 2, 1], [2, 1, 0], [1, 2, 0], [2, 0, 1]].map(p => p.map((v, i) => [w[v].id, m, k[i]])); gruplar.push({ tur: 'pencere sıra ' + m, id: w[0].id, g }); }
      /* eleme: aday önce yalnız pencere sonuna kadar çözülür (tam çözümün yedide biri kadar iş); penceredeki işlerin bitişindeki
         kayma işin bugünkü bitişine eklenir, tezgâhın pencere sonundaki kayması o tezgâhta sonra gelen geciken işlere yansıtılır.
         Tahmin yalnız ayıklar; aday pencere başından sonrası tam çözülüp motorun ölçüsüyle karşılaştırılmadan kabul edilmez. */
      const kesik = {}; for (const id in cur.ops) if (cur.ops[id].S < b) kesik[id] = cur.ops[id];
      const cxW = { ...cx, kesik, ops: cx.ops.filter(o => kesik[o.id]) }; const curW = { ...cur, ops: kesik };
      const kes = mods => { const p = lnsDecode(stW, curW, mods, cxW, false); dec++; is += 0.15; return p; };
      const Q0 = kes([]); const fail0 = (Q0.fail || []).length;
      const isW = new Set(); for (const id in kesik) { const r = kesik[id]; if (r.S >= a - 1e-9 && !r.done && !r.act) isW.add(r.job); }
      const kuyruk = {}; for (const m in byM) { let w = 0; const g = new Set(); for (const r of byM[m]) if (r.S >= b && !isW.has(r.job) && !g.has(r.job) && E.J[r.job] && E.J[r.job].T > 0) { g.add(r.job); w += pw(r.job); } kuyruk[m] = w; }
      const son = Q => { const jC = {}, mC = {}; for (const id in Q.ops) { const r = Q.ops[id]; if (isW.has(r.job) && !(jC[r.job] >= r.C)) jC[r.job] = r.C; if (!r.fas && !(mC[r.m] >= r.C)) mC[r.m] = r.C; } return { jC, mC }; };
      const s0 = son(Q0);
      const skor = Q => { const { jC, mC } = son(Q); let v = 0;
        for (const j of isW) { const J = E.J[j]; if (!J || !isFinite(J.C)) continue; const due = cx.jobs[j].due; if (due == null) continue; v += pw(j) * Math.max(0, J.C + (jC[j] || 0) - (s0.jC[j] || 0) - due); }
        for (const m in mC) if (kuyruk[m]) v += kuyruk[m] * Math.max(0, mC[m] - (s0.mC[m] || 0));
        return v; };
      const v0 = skor(Q0);
      let iyi = false;
      for (const G of gruplar) {
        const aday = [];
        for (const mods of G.g) { if (sure()) break; const Q = kes(mods); if ((Q.fail || []).length > fail0) continue; const v = skor(Q); if (v < v0 - .5) aday.push({ mods, v }); }
        aday.sort((x, y) => x.v - y.v);
        let en = null;
        for (const x of aday.slice(0, DOGRULA)) { if (sure()) break; const p = lnsDecode(stW, cur, x.mods, cx, false); dec++; is += pay + 0.1; const e = evaluate(p, st, ref, true);
          if (ok(p, e) && cmpEv(e, E) > 0 && (!en || cmpEv(e, en.e) > 0)) en = { p, e }; }
        if (en) { log.push({ tur: G.tur, id: G.id, by: lexWhy(en.e, E), dW: E.wT - en.e.wT, dChg: en.e.chg - E.chg, dSu: E.suH - en.e.suH }); cur = temizle(en.p); slack(cur, cx); E = en.e; acc++; iyi = true; break; }
        if (bitti) break;
      }
      /* iyileşen pencere bir kez daha denenir, yoksa pencere yarım boy ilerler */
      konum = iyi ? a : sonra; KONUM.set(cx, konum); is += 0.02;
      if (iyi) bosPencere = 0; else if (++bosPencere > nPencere) break;
    }
    return { plan: cur, e: evaluate(cur, st, ref), e0: E0, dec, acc, log, ms: Date.now() - t0 };
  }
}
kayanPencereKur();
/* sayfanın işçisi her girdide ağırlıkları ve TL amacını girdiden alır (zu TL_ISCI, zw PD_ISCI); sunucunun çözücüsü ve değerlendirmesi de */
/** @param {MotorDurumu} [st] */
function stHazirla(st) { olcekKur(st && st.w); if (st.PWek) Object.assign(PW, st.PWek); if (st.tlAmac) { TL_AMAC.kT = 1; Object.assign(TL_AMAC, st.tlAmac); } return st; }
