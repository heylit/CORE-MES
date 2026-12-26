// @ts-check
/* ---------- Sunucu çözücüsünün girdisi (ADR 0018 karar 3 ve 5) ----------
   Asıl plana yazan komutta plan modülü işleri kendi kimlikleriyle verir (anahtar "emir no|OP no", makine kimliği, gerçek an). Bu dosya
   onları motorun diline çevirir; girdi.js ve durum.js ile aynı bağlamda yüklenir (plan-girdisi.ts), sayfa nesnesi kullanmaz.
   Reçete ve Rota çerçevesi sunucunun emir, malzeme ve rotasını kayda yazmaz (kayıtta bağlanmadan önceki yerel emirler kalır, kart #1185);
   sunucu bu yüzden kaynak okumasındaki güncel dilimleri kaydın üstüne koyar (çerçevenin baglaUygula'sının ekransız karşılığı). */

/* Kaydın planlama alanları (P) açık çalışmanındır: başlangıç, takvim ve ayarlar sayfada değişir. Dağılan diziler kayıttan kurulur. */
function sunucuPlani(D0) {
  const P = {};
  for (const x of Object.keys(D0 || {})) if (!RR_DAGILAN.includes(x)) P[x] = rrKopya(D0[x]);
  return P;
}

/* Dönen: { S, st, baslangic, yerlesmeyen, kimlik } ya da çalışma yoksa null. istek: plan modülünün PlanMotoruIstegi'si, anlar ISO metin.
   - Yalnız istekte geçen emirler plana girer; havuzdaki (taslak) emir de, istekte geçiyorsa.
   - Vardiyası tanımsız tezgâhtaki kuyruk işi vardiyasiz'dadır, dizilmez (168 b).
   - Kuyruktaki işler taban plana tezgâh sırasıyla girer; sıra anahtarı dondurma sınırının ötesindedir (dondurulmaz, sabit kipte dizilir).
   - Sabit iş gerçek saatiyle bağlanır; motorda karşılığı yoksa tezgâhı o aralıkta kapalı sayılır (başka iş üstüne yerleşmez).
   - Çalışan adım çerçevedeki gibi sunucunun kalanıyla (calisanBirlestir).
   - Emrin istekte geçmeyen adımı (bitmiş, fason ya da kişi kaynaklı) şimdi bitmiş sayılır: ardılını bekletmez.
   Açık çalışmanın denemeye ait parçaları (kilit, olay, elle gerçekleşen) asıl plana girmez; arıza, fazla mesai ve kısıt gevşetmeleri
   (S.kapali: atölyenin planlama modeli, örneğin ayarcı tutulmuyorsa ayarcı kısıtı kapalı) girer. */
function sunucuCozumGirdisi(calisma, kayit, kaynak, istek, bugun) {
  if (!calisma || !calisma.D) return null;
  const S0 = clone(calisma);
  tmiTabanKur(S0.D, bugun);
  baslangicTazele(S0, Date.parse(istek.simdi));
  Object.assign(S0, { locks: {}, olaylar: [], gercek: {}, ekAdimlar: [], rrSavedAt: -1 });
  /* 3600: durdurulan (w) planlama ekranının varsayımıdır; terminalde süren iş sunucuda durmadı. İşaretin tamamı boşaltılır: kuyrukta olmayan
     çalışan adım yerinde ve kalan süresiyle sabit kalır, ardılı bitişinden sonraya dizilir (işaret kalsa çalışan kaydı silinir, adım şimdi
     bitmiş sayılır). Öteki durdurulanlarda işaretin etkisi zaten yoktur: kuyruktaki çalışan adımın kaydı motora gitmez, kalan adedi aşağıda
     okunandan kurulur; artık sürmeyen adımın çalışan kaydı yoktur. */
  if (S0.w && S0.w.durdurulan) S0.w = Object.assign({}, S0.w, { durdurulan: {} });
  const nolar = new Set();
  for (const a of [...istek.kuyruklar.flatMap(q => q.anahtarlar), ...(istek.kisiKuyruklari || []).flatMap(q => q.anahtarlar), ...istek.sabitler.map(x => x.anahtar),
    ...(istek.kisiSabitleri || []).map(x => x.anahtar), ...istek.calisanlar.map(x => x.anahtar)]) nolar.add(a.slice(0, a.lastIndexOf('|')));
  /* 1408: taslağın denemesi (P6) ve emir önizlemesi girdiye uygulanır, sahibi modülün verisi değişmez. Sanal emir (acil sipariş, önizlenen
     emir) sunucunun emirlerine ürünün yürürlükteki rotasıyla eklenir; öncelik ve teslim denemesi emrin kendisine. */
  const sanal = (istek.sanalEmirler || []).map(x => ({ id: 'sanal-' + x.no, no: x.no, itemId: String(x.malzemeId), qty: x.adet, start: x.baslangic || null, due: x.teslim || null, priority: x.oncelik, status: 'serbest' }));
  const degisen = new Map((istek.emirDegisiklikleri || []).map(x => [x.emirNo, x]));
  const denemeli = o => { const d = degisen.get(o.no); return d ? Object.assign({}, o, d.oncelik != null ? { priority: d.oncelik } : {}, d.teslim != null ? { due: d.teslim } : {}) : o; };
  const asil = o => denemeli(o.status === 'taslak' ? Object.assign({}, o, { status: 'serbest' }) : o);
  /* girdiKur kaynak okumasını kaydın üstüne yeniden koyar (sunucuKaydi): emir süzgeci okumanın kendisine de uygulanır */
  const durum0 = kaynak && kaynak.durum ? kaynak.durum : {};
  const e0 = durum0.emirler;
  const durum = e0 && Array.isArray(e0.orders) ? Object.assign({}, durum0, { emirler: Object.assign({}, e0, { orders: [...e0.orders, ...sanal].filter(o => nolar.has(o.no)).map(asil) }) }) : durum0;
  const k = sunucuKaydi(kayit, durum, S0.D, bugun);
  k.plan = sunucuPlani(S0.D);
  k.orders = (k.orders || []).filter(o => nolar.has(o.no)).map(asil);
  k.savedAt = 0;
  S0.simdi = tmiSaat(S0.D, istek.simdi);
  /* çalışan adım plan modülünün verdiğidir; sağlam ve adım adedi kaynak okumasından */
  const okunan = new Map((Array.isArray(durum.calisanAdimlar) ? durum.calisanAdimlar : []).map(c => [c.anahtar, c]));
  /* 671 a (Motor A, A4 3b): planlamacı çalışan işin önüne iş koyduysa çalışan iş kuyruktadır: yeri sabit değildir, kalan adediyle
     (sayım varsa ayarsız) kuyruktaki sırasında yeniden dizilir. */
  const kuyruktaki = new Set(istek.kuyruklar.flatMap(q => q.anahtarlar));
  const calisanlar = istek.calisanlar.filter(c => c.makineId != null && !kuyruktaki.has(c.anahtar)).map(c => {
    const o = okunan.get(c.anahtar) || {};
    return { anahtar: c.anahtar, makineId: String(c.makineId), baslangic: c.baslangic, sayimAni: dakikaSonu(c.sayimAni), kalanVerimliDk: c.kalanVerimliDk, saglam: o.saglam, adet: o.adet };
  });
  const g = girdiKur(S0, k, { durum: Object.assign({}, durum, { calisanAdimlar: calisanlar }), ek: kaynak && kaynak.ek ? Object.assign({}, kaynak.ek, { ekAdimlar: null }) : null }, bugun); /* 4744: ek adım burada iştir (ekAdimlariEkle) */
  if (!g) return null;
  const st = g.st, D = g.S.D;
  /* Emrin adım yeri bu çözümde adım başına kurulan hatlarla girer (emirFasonlariniEkle, emirYerleriniEkle) */
  for (const s of [...(st.D.siparisler || []), ...(D.siparisler || [])]) delete s.adimYeri;
  delete st.kontrolGecen;
  const simdi = tmiSaat(D, istek.simdi);
  if (simdi != null && simdi >= 0) st.now = simdi;
  /* 1408: arıza denemesindeki makine ufuk boyunca kapalı, kapalı gün denemesi tatil */
  for (const m of istek.kapaliMakineler || []) st.down.push({ id: 'ariza-' + m, m: String(m), from: st.now, to: st.now + HDAYS * 24, neden: 'ariza' });
  if ((istek.kapaliGunler || []).length) st.D.tatiller = [...new Set([...(st.D.tatiller || []), ...istek.kapaliGunler])];
  const opOf = tmiIslemler(k, D);
  /* B-2483-16: sağlam adedi emri karşılamış çalışan adımın kalanı 0'dır; 1 adet uydurulmaz. Sıfır süreli yer yazılamaz (bitiş başlangıçtan
     sonra olmalı): adım kuyruğa yeniden dizilmez, şimdi bitmiş sayılır, ardılı onu beklemez; yer yazılmaz, yerleşmeyen de sayılmaz. */
  const kalaniYok = new Set();
  for (const c of istek.calisanlar) {
    const id = opOf[c.anahtar], o = okunan.get(c.anahtar) || {};
    if (!id || !kuyruktaki.has(c.anahtar) || !isFinite(+o.adet)) continue;
    const kalan = Math.max(0, +o.adet - (+o.saglam || 0));
    if (kalan === 0) { kalaniYok.add(id); continue; }
    st.D.opAdet = Object.assign({}, st.D.opAdet, { [id]: kalan });
    if (+o.saglam > 0) st.ayarsiz = Object.assign({}, st.ayarsiz, { [id]: 1 });
  }
  for (const id of kalaniYok) { const a = st.gercek && st.gercek[id]; if (a && a.S != null) st.gercek[id] = Object.assign({}, a, { C: Math.max(st.now, a.S) }); }
  /* 3355 a: firması ya da süresi belli olmayan fason adımın süresi motor ayarındandır */
  const fasonGun = st.w && +st.w.fasonGun > 0 ? +st.w.fasonGun : FASON_VARSAYILAN_GUN;
  fasonlariAdimaCevir(k, st.D, fasonGun);
  emirFasonlariniEkle(st.D, durum.emirler, k, fasonGun);
  emirYerleriniEkle(st.D, durum.emirler, k);
  const kisiYeri = kisiTezgahlariniEkle(k, st.D, istek, opOf, durum.emirler);
  const adayliEkler = ekAdimlariEkle(k, st.D, istek, opOf, kisiYeri);
  hedefsizAyarsiz(st);
  kuyrukMakineleriniEkle(k, st.D, istek, opOf);
  kuyruktanKisiTezgahiniCikar(st.D, istek, opOf);
  fasonBeklemeleriniEkle(st.D, istek, opOf);
  /* 690 b: emirler arası öncül (parti kolu, Motor A'nın B7 kuralı); motor öncülü yalnız rotadan, emrin içinde kurar */
  st.ekOncul = (istek.baglar || []).map(x => [opOf[x.anahtar], opOf[x.oncul]]).filter(([a, p]) => a && p && a !== p);
  /* 5185: kuyruğun makinesi planın verdiği yerdir; rotada başka makine seçili olsa da iş orada dizilir */
  st.elleYer = Object.fromEntries(istek.kuyruklar.flatMap(q => q.anahtarlar.flatMap(a => (opOf[a] ? [[opOf[a], String(q.makineId)]] : []))));
  const cx = compile(st);
  const kimlik = {};
  for (const [a, id] of Object.entries(opOf)) kimlik[id] = a;
  const yerlesmeyen = [];
  const ops = {};
  const frz = st.now + (st.w.dondurma || 0);
  const sira = new Set();
  /* 168 b: vardiyası tanımsız tezgâhın işi yerleşmez ama komutu durdurmaz; plan uyarıyla boş bırakır */
  const vardiyasiz = [];
  /* 4869: yerleşmeyen bu iş bitmiş sayılmaz; ardılı onu bekler (981 a-1). İşlem kimliği -> tezgâh */
  const yersiz = {};
  /* arıza denemesindeki makine vardiyasız değildir: 'yeni' kipte işi başka adaya gider, 'sabit' kipte yerleşmez */
  const arizali = new Set((istek.kapaliMakineler || []).map(String));
  const takvimsiz = m => { const M = cx.M[String(m)]; return !arizali.has(String(m)) && !!M && M.rw.length === 0; };
  const kuyruklar = [...istek.kuyruklar.map(q => ({ m: () => String(q.makineId), anahtarlar: q.anahtarlar, baslangiclar: q.baslangiclar })),
    ...(istek.kisiKuyruklari || []).map(q => ({ m: a => kisiYeri(a, q.kisiId), anahtarlar: q.anahtarlar }))];
  const yerSirasi = kuyrukSirasi(kuyruklar);
  kuyruklar.forEach((q, mi) => q.anahtarlar.forEach((a, i) => {
    const id = opOf[a]; if (kalaniYok.has(id)) return;
    if (!id || !cx.byId[id]) { yerlesmeyen.push(a); return; }
    const m = q.m(a);
    if (takvimsiz(m)) { vardiyasiz.push(a); yersiz[id] = m; return; }
    const S = frz + 1 + yerSirasi[mi][i] * 1e-6;
    ops[id] = { id, job: cx.byId[id].job, m, S, C: S + 1e-7 };
    sira.add(id);
  }));
  /* B-2482-11: aday tezgâhlı kuyruksuz ek adım kuyruk işi gibi okunur (sunucu yerini yazar): tabanda ilk adayının sonundadır; sabit kip
     orada tutar, yeni kip motorun seçtiği adaya koyar. Tabana girmeseydi aşağıdaki döngü onu "şimdi bitmiş" sayardı. */
  for (const e of adayliEkler) {
    const id = opOf[e.anahtar]; if (!id || sira.has(id)) continue;
    /* motorda olmayan aday (pasif ya da tanımsız tezgâh) atlanır; hiçbiri yoksa adım yerleşmez, ardılı onu bekler (bitmiş sayılmaz) */
    const m = e.adaylar.find(x => cx.M[x]);
    if (!cx.byId[id] || m == null) { yerlesmeyen.push(e.anahtar); continue; }
    const S = frz + 1 + 0.9 + sira.size * 1e-6;
    ops[id] = { id, job: cx.byId[id].job, m, S, C: S + 1e-7 };
    sira.add(id);
  }
  const calisan = new Set(Object.keys(st.gercek || {}));
  /* 669 a (Motor A gibi): ileride yeri sabit iş (kilitli, dondurulmuş, bölünmüş parça) sabitYer'dedir: tezgâhın boş anını ilerletmez, önüne
     sığan kuyruk işi önce yapılır, ardılı onun bitişini bekler. Bölünmüş işin en geç biten parçası işin yeridir, öteki parçalar tezgâhı kapatır. */
  /* 3734: işin yeri bütün parçalarına bakılarak seçilir: geçmişte başlamış bir parça (gerçekleşen sayılır) geç biten parçayı gölgelemez,
     ardıl son parçanın bitişini bekler ve geç parçanın tezgâhı kapalı kalır. */
  /* 3793: akışlı ardıl sabit öncülün her parçasının ilk devir partisini bekler (motorun pay kuralı, engine predBound: payların lot1'inin en
     büyüğü); yerin lot1'i parçaların ilk devir anlarının en büyüğüdür. Yoksa geçmişte başlamış sabit parça gerçekleşen sayılır, ilk partisi
     başladığı an okunur ve akışlı ardıl öncülden önce dizilir (sıra denetimi canlıya almayı kapatır). */
  const sabitYer = {}, yeri = {}, lotu = {};
  const ilkParti = (id, m, S, C) => {
    const o = cx.byId[id], M = cx.M[m], c = o && (o.c.find(x => x.m === m && !x.fas) || o.c.find(x => !x.fas));
    return !M || !c ? C : Math.min(C, adv(M.rw, adv(M.sw, S, c.su || 0), ilkRun(o, c, cx)));
  };
  const kapat = x => st.down.push({ id: 'sabit-' + st.down.length, m: x.m, from: x.S, to: x.C, neden: 'sabit' });
  for (const x of [...istek.sabitler, ...(istek.kisiSabitleri || []).map(y => Object.assign({}, y, { makineId: kisiYeri(y.anahtar, y.kisiId) }))]) {
    const id = opOf[x.anahtar], m = String(x.makineId), S = tmiSaat(D, x.baslangic), C = tmiSaat(D, dakikaSonu(x.bitis));
    if (S == null || C == null || !cx.M[m]) continue;
    if (!id || !cx.byId[id] || sira.has(id) || calisan.has(id)) { kapat({ m, S, C }); continue; }
    lotu[id] = Math.max(lotu[id] ?? -Infinity, ilkParti(id, m, S, C));
    const o = yeri[id];
    if (o && o.C >= C) { kapat({ m, S, C }); continue; }
    if (o) kapat(o);
    yeri[id] = { m, S, C };
  }
  for (const id in yeri) { const y = Object.assign({}, yeri[id], { lot1: Math.min(yeri[id].C, lotu[id]) }); if (y.S < st.now - 1e-9) st.gercek[id] = y; else sabitYer[id] = y; }
  st.sabitYer = sabitYer;
  st.yersiz = yersiz;
  /* istekte geçmeyen adım: şimdi bitmiş; motor onu yalnız ardılının öncülü olarak görür. Fason adım ise (CA-2) öncülünden sonra döner:
     kuyruktaki ardılı onu bekler. */
  for (const o of cx.ops) {
    if (o.asil && yersiz[o.asil]) yersiz[o.id] = yersiz[o.asil];
    if (yersiz[o.id]) continue;
    /* 1952 iş 2b: kuyruktaki adımın motorca açılan payları (engine.js compile, o.asil) kuyruktadır; bitmiş sayılmaz */
    if (sira.has(o.id) || (o.asil && sira.has(o.asil)) || st.gercek[o.id] || sabitYer[o.id] || !o.c.length) continue;
    if (o.c.every(x => x.fas) && (cx.FS[o.c[0].m.slice(1)] || {}).hemen) {
      const S = Math.max(frz + 1, ...o.pr.map(([p]) => (ops[p] ? ops[p].S : -Infinity))) + 1e-9;
      ops[o.id] = { id: o.id, job: o.job, m: o.c[0].m, S, C: S + 1e-7, fas: 1 };
      continue;
    }
    const c = o.c.find(x => !x.fas) || o.c[0];
    ops[o.id] = { id: o.id, job: o.job, m: c.m, S: st.now, Su: st.now, C: st.now, lot1: st.now, su: 0, run: 0, bitti: 1, fas: c.fas ? 1 : undefined };
  }
  /* 981 a-1: yerleşmeyen işin nedeni öncülünden okunur (öncül yerleşmediyse ardılı da yerleşmez) */
  const oncul = {};
  for (const id of sira) oncul[id] = cx.byId[id].pr.map(([p]) => p);
  return { st, baslangic: D.meta.baslangic, taban: { ops }, yerlesmeyen, vardiyasiz, kimlik, sira: [...sira], oncul };
}

/* Kuyrukların bütün işleri tek sıraya dizilir: motor ortak kaynağı (operatör, ayarcı, aparat) tezgâhlara bu sırayla dağıtır. Sıra işin
   planlamacının gördüğü plandaki başlangıcıdır; tezgâh numarasıyla dağıtılsaydı iki tezgâhın aynı kişiyi bekleyen işleri yer değiştirirdi.
   Tezgâhın kendi sırası bozulmaz (saat kuyruk boyunca geri gitmez); saati olmayan iş öndekinin saatini alır, kuyruğun başındaysa arkasındakinin.
   Hiç saati olmayan kuyruklar kuyruk yeri, sonra tezgâh sırasıyla dizilir. */
function kuyrukSirasi(kuyruklar) {
  const hepsi = kuyruklar.flatMap((q, mi) => {
    const an = q.anahtarlar.map((_, i) => { const t = Date.parse((q.baslangiclar || [])[i] ?? ''); return Number.isFinite(t) ? t : null; });
    let son = an.find(t => t !== null) ?? Infinity;
    return an.map((t, i) => { if (t !== null && t > son) son = t; return { mi, i, t: son }; });
  });
  const yer = kuyruklar.map(() => []);
  hepsi.sort((a, b) => (a.t === b.t ? 0 : a.t - b.t) || a.i - b.i || a.mi - b.mi).forEach((x, n) => { yer[x.mi][x.i] = n; });
  return yer;
}
/* 669 a, Motor A'nın kuralı (CA-2, #1424): fason adım önceki iç adımın bitişinden rotadaki termin günü kadar sonra döner (termini girilmemiş
   fason uretim-emirleri'nin FASON_VARSAYILAN_GUN'ü, 7 gün); çıkış günü, saati ve kapasitesi beklenmez. Süre firmanın değil adımındır: her
   fason adıma ayrı, hemen çıkan bir fasoncu kurulur. Yalnız sunucu çözümünde; sayfa motoru firmanın çıkış ayarıyla çözmeyi sürdürür. */
function fasonlariAdimaCevir(k, D, fasonGun = FASON_VARSAYILAN_GUN) {
  D.fasoncular = (D.fasoncular || []).slice();
  for (const u of D.urunler || []) {
    const adimlar = ((((k && k.routes) || {})[u.id] || {}).steps || []).slice().sort((p, q) => p.seq - q.seq);
    (u.rota || []).forEach((r, i) => {
      if (!r.fason) return;
      const a = adimlar[i], gun = a && +a.terminGun > 0 ? +a.terminGun : fasonGun, id = '~' + u.id + '.' + r.k;
      const dis = r.fason === FASON_DIS_KONTROL;
      D.fasoncular.push({ id, ad: dis ? FASON_DIS_KONTROL_AD : r.fason === '~belirsiz' ? 'Firma belirlenmedi' : 'fason', hemen: true, sureGun: gun, kapasite: null, cikisGunleri: GUNLER.slice(), ...(dis ? { disKontrol: true } : {}) });
      r.fason = id;
    });
  }
}
/* 988 a (983 b'nin istisnası): emirde sonradan fasona alınan adım (uretim-emirleri, emrin adım kaydı; durum.emirler.opYer, anahtar
   "emir|root|rotadaki sıra") rotadaki fason adım gibi döner: önceki iç adımın bitişinden emrin termin günü kadar sonra (girilmemişse
   FASON_VARSAYILAN_GUN). Emre özel ürün kopyası kurulur; adımın tezgâhı yoktur, kuyruğa girmez.
   1559 a: çok katmanlı emrin alt düğüm adımı opYer'de değil, düğümün adım listesindedir (girdi.js emirAdimYerleri ikisini birlikte verir).
   4362: emirdeki dış kontrol adımı (opYer kontrolDisi; rotada dış kontrol ya da emirde sonradan dış kontrole alınmış) da fason gibi döner:
   süresi emrin termin günü, yoksa fason süresi; öncülü bittiyse ya da adım başladıysa geçen gün (gecenGun) düşülür (Üretim Emirleri'nin
   bekleme kuralı). */
const disKontrolGunu = (y, fasonGun) => Math.max(0, (+y.terminGun > 0 ? +y.terminGun : fasonGun) - (+y.gecenGun > 0 ? +y.gecenGun : 0));
function emirFasonlariniEkle(D, emirler, k, fasonGun = FASON_VARSAYILAN_GUN) {
  const urun = new Map((D.urunler || []).map(u => [u.id, u]));
  const sip = new Map((D.siparisler || []).map(s => [String(s.id), s]));
  for (const { sid, i, y } of emirAdimYerleri(k, emirler)) {
    if (y.fasonId == null && !y.kontrolDisi) continue;
    const s = sip.get(sid);
    let u = s && urun.get(s.urun);
    if (!u || !u.rota || !u.rota[i]) continue;
    const dis = !!y.kontrolDisi && y.fasonId == null;
    /* B-2483-11: rotada zaten fason olan adımın süresi emrin adım kopyasındandır: emrin termin günü, yoksa Satın Alma'nın tahmini (tahminGun),
       yoksa rotanın süresi; rotanınkiyle aynıysa ürün kopyalanmaz */
    if (u.rota[i].fason) {
      const f = (D.fasoncular || []).find(x => x.id === u.rota[i].fason);
      const gun = dis ? disKontrolGunu(y, fasonGun) : +y.terminGun > 0 ? +y.terminGun : +y.tahminGun > 0 ? +y.tahminGun : null;
      if (!f || gun === null || +f.sureGun === gun) continue;
      if (!u.emreOzel) {
        u = Object.assign({}, u, { id: u.id + '#' + sid, emreOzel: true, rota: u.rota.map(r => Object.assign({}, r)) });
        D.urunler = [...D.urunler, u]; urun.set(u.id, u); s.urun = u.id;
      }
      const fid = '~' + u.id + '.' + u.rota[i].k;
      D.fasoncular = [...(D.fasoncular || []), Object.assign({}, f, { id: fid, sureGun: gun }, dis ? { ad: FASON_DIS_KONTROL_AD, disKontrol: true } : {})];
      u.rota[i] = Object.assign({}, u.rota[i], { fason: fid });
      continue;
    }
    if (!u.emreOzel) {
      u = Object.assign({}, u, { id: u.id + '#' + sid, emreOzel: true, rota: u.rota.map(r => Object.assign({}, r)) });
      D.urunler = [...D.urunler, u]; urun.set(u.id, u); s.urun = u.id;
    }
    const id = '~' + u.id + '.' + u.rota[i].k, gun = dis ? disKontrolGunu(y, fasonGun) : +y.terminGun > 0 ? +y.terminGun : +y.tahminGun > 0 ? +y.tahminGun : fasonGun;
    D.fasoncular = [...(D.fasoncular || []), { id, ad: dis ? FASON_DIS_KONTROL_AD : 'fason', hemen: true, sureGun: gun, kapasite: null, cikisGunleri: GUNLER.slice(), ...(dis ? { disKontrol: true } : {}) }];
    u.rota[i] = Object.assign({}, u.rota[i], { fason: id, tezgahlar: [] });
  }
}
/* 1567 a, 1559 a: adımın emirdeki istasyonu ve süresi (emirAdimYerleri; stationId, setup, cycle) rotadakinden ayrıysa motor emrinkini
   kullanır (planın TS tarafı süreyi zaten iş emrinden okur). Emre özel ürün kopyasında o istasyonun makineleri ilk aday olur ve emrin
   süresini alır; rotadaki öteki istasyonlar kendi süreleriyle aday kalır. Rotada fason olup emirde içeri alınan adım iç adım olur. Boş
   süre alanı rotanınkidir (sıfır uydurulmaz); istasyonu ya da makinesi olmayan adım ve kişi adımı değişmez. Eşleme 988 a gibi rotadaki sıradır.
   4366 a: emirdeki adımdan sonraki bekleme (opYer.bekleme, dk; boş = yok) rotadakinden ayrıysa emre özel kopyada adımın beklemesi
   (saat) emrinkidir; alan gelmezse rotanınki kalır. Fark saat olarak karşılaştırılır (10 ile '10.0000' aynıdır, gereksiz kopya yok). */
function emirYerleriniEkle(D, emirler, k) {
  const urun = new Map((D.urunler || []).map(u => [u.id, u]));
  const sip = new Map((D.siparisler || []).map(s => [String(s.id), s]));
  const sayi = x => x == null || x === '' || !isFinite(+x) ? null : +x;
  for (const { sid, itemId, i, y } of emirAdimYerleri(k, emirler)) {
    /* 4362: dış kontrol adımı iç adıma çevrilmez (emirFasonlariniEkle onu fason gibi kurdu) */
    if (y.fasonId != null || y.kontrolDisi) continue;
    const s = sip.get(sid), a = itemId != null && rotaAdimlari(k, itemId)[i];
    let u = s && urun.get(s.urun);
    if (!u || !a || !u.rota || !u.rota[i]) continue;
    const bek = y.bekleme === undefined ? null : y.bekleme == null ? 0 : sayi(y.bekleme) == null ? null : Math.max(0, sayi(y.bekleme)) / 60;
    const bekFarki = bek != null && Math.abs(bek - (+u.rota[i].bekleme || 0)) > 1e-6;
    const ist = y.stationId != null ? String(y.stationId) : a.stationId != null ? String(a.stationId) : null;
    const ayar = sayi(y.setup) ?? sayi(a.setup) ?? 0, cevrim = sayi(y.cycle) ?? sayi(a.cycle) ?? 0;
    const fason = !!u.rota[i].fason;
    /* kişi adımı (rotada istasyonsuz, fasonsuz) kişinin istasyonunu taşır; makineye açılmaz */
    const yerAyri = !(!fason && a.stationId == null) && ist != null
      && !(!fason && ist === String(a.stationId) && ayar === (sayi(a.setup) ?? 0) && cevrim === (sayi(a.cycle) ?? 0));
    const makineler = yerAyri ? (D.tezgahlar || []).filter(m => String(m.grup) === ist) : [];
    if (!makineler.length && !bekFarki) continue;
    if (!u.emreOzel) {
      u = Object.assign({}, u, { id: u.id + '#' + sid, emreOzel: true, rota: u.rota.map(r => Object.assign({}, r)) });
      D.urunler = [...D.urunler, u]; urun.set(u.id, u); s.urun = u.id;
    }
    const r = Object.assign({}, u.rota[i]);
    if (makineler.length) {
      const grupOf = id => (D.tezgahlar.find(m => String(m.id) === String(id)) || {}).grup;
      const oteki = fason ? [] : (u.rota[i].tezgahlar || []).filter(t => String(grupOf(t.id)) !== ist);
      r.tezgahlar = [...makineler.map(m => ({ id: m.id, ayar, cevrim })), ...oteki];
      if (!fason && ist === String(a.stationId)) r.tezgahlar = makineSecimiUygula(r.tezgahlar, a, grupOf);
      delete r.fason;
    }
    if (bekFarki) { if (bek > 0) r.bekleme = bek; else delete r.bekleme; }
    u.rota[i] = r;
  }
}
/* 671 a (Motor A, H3): planlamacı işi rota dışı makineye elle koyabilir. O makine adımın adayları arasına rotadaki ilk tezgâhın
   süreleriyle girer (verim tezgâhındır); yalnız bu çözümde. */
/* 686 a: rotada olmayan ek adım (rework, tamir, ek) emrin kendi adımıdır; motor onu rotadan tanımaz. Plan modülü adımı, süresini (ayar ve
   parça başı dakika), adedini ve emrin içindeki öncül ve ardılını verir. Emre özel ürün kopyası kurulur: adım öncülünden sonra girer, ardılı
   onu bekler, makinesi kuyruğundaki tezgâhtır. Kuyrukta olmayan ek adım eklenmez (yerleşmeyen kalır). Ekler emirdeki sırayla gelir: önceki ek
   adım sonrakinin öncülü olabilir. */
function ekAdimlariEkle(k, D, istek, opOf, kisiYeri) {
  const ekler = istek.ekAdimlar || [], adayli = []; if (!ekler.length) return adayli;
  const makine = {}; for (const q of istek.kuyruklar) for (const a of q.anahtarlar) makine[a] = String(q.makineId);
  for (const q of istek.kisiKuyruklari || []) for (const a of q.anahtarlar) makine[a] = kisiYeri(a, q.kisiId);
  /* 4880: yeri sabit ek adım da emrin adımıdır; tezgâhı sabit yerininkidir, ardılı bitişini bekler */
  for (const x of istek.sabitler) makine[x.anahtar] = makine[x.anahtar] || String(x.makineId);
  for (const x of istek.kisiSabitleri || []) makine[x.anahtar] = makine[x.anahtar] || kisiYeri(x.anahtar, x.kisiId);
  const urun = new Map((D.urunler || []).map(u => [u.id, u]));
  const sip = new Map((D.siparisler || []).map(s => [String(s.id), s]));
  const emirId = new Map(((k && k.orders) || []).map(o => [o.no, String(o.id)]));
  const kOf = a => { const id = a && opOf[a]; return id ? id.slice(id.lastIndexOf('.') + 1) : null; };
  for (const e of ekler) {
    const n = e.anahtar.lastIndexOf('|'), sid = emirId.get(e.anahtar.slice(0, n)), s = sid && sip.get(sid), m = makine[e.anahtar];
    /* B-2482-11: kuyrukta olmayan ek adım, sunucunun verdiği aday tezgâhlarından (operasyon kataloğu) birine yerleşir; aday da yoksa eklenmez */
    const adaylar = m ? null : (Array.isArray(e.adaylar) ? e.adaylar : []).filter(a => a && a.makineId != null && String(a.makineId) !== '')
      .map(a => ({ id: String(a.makineId), ayar: +a.ayarDk || 0, cevrim: +a.birimDk || 0 }));
    if (opOf[e.anahtar] || !s || !(m || (adaylar && adaylar.length)) || !urun.get(s.urun)) continue;
    let u = urun.get(s.urun);
    if (!u.emreOzel) {
      u = Object.assign({}, u, { id: u.id + '#' + sid, emreOzel: true, rota: u.rota.map(r => Object.assign({}, r)) });
      D.urunler = [...D.urunler, u]; urun.set(u.id, u); s.urun = u.id;
    }
    const yeni = 'e' + e.anahtar.slice(n + 1), on = kOf(e.oncul), ar = kOf(e.ardil);
    const i = ar == null ? -1 : u.rota.findIndex(r => String(r.k) === ar);
    u.rota.splice(i < 0 ? u.rota.length : i, 0, { k: yeni, ad: e.ad || yeni, bag: on == null ? [] : [[on, 'b']], aile: '', tezgahlar: m ? [{ id: m, ayar: +e.ayarDk || 0, cevrim: +e.birimDk || 0 }] : adaylar });
    if (i >= 0) u.rota[i + 1] = Object.assign({}, u.rota[i + 1], { bag: [...(u.rota[i + 1].bag || []).filter(([q]) => String(q) !== on), [yeni, 'b']] });
    const id = sid + '.' + yeni;
    opOf[e.anahtar] = id;
    if (e.adet != null && +e.adet >= 0) D.opAdet = Object.assign({}, D.opAdet, { [id]: +e.adet });
    if (!m) adayli.push({ anahtar: e.anahtar, adaylar: adaylar.map(a => a.id) });
  }
  return adayli;
}
/* 1202: Üretim Emirleri fason adımı plana iş olarak vermez; sonraki adım fasonun kalan süresini (gün) taşır. Motor rotadaki ve emirdeki
   fasonu kendisi bilir, ek adımın (rework, tamir, ek) fasonunu bilmez. Öncülü motorda fason olmayan kuyruk işinin önüne o kadar süren, hemen
   çıkan bir fason adımı konur (emirFasonlariniEkle gibi): iş öncülünün bitişinden, öncülü yoksa şimdiden o süre sonra başlar. */
function fasonBeklemeleriniEkle(D, istek, opOf) {
  const bekle = istek.fasonBekleme || []; if (!bekle.length) return;
  const urun = new Map((D.urunler || []).map(u => [u.id, u]));
  const sip = new Map((D.siparisler || []).map(s => [String(s.id), s]));
  for (const x of bekle) {
    const id = opOf[x.anahtar]; if (!id || !(+x.gun > 0)) continue;
    const n = id.lastIndexOf('.'), sid = id.slice(0, n), k = id.slice(n + 1), s = sip.get(sid);
    let u = s && urun.get(s.urun);
    const r = u && (u.rota || []).find(y => String(y.k) === k);
    if (!r || r.fason) continue;
    const fasonMu = q => !!(u.rota.find(y => String(y.k) === String(q)) || {}).fason;
    /* 4194 a: öncül rotadaki fasonsa motor onun süresini bilir; yalnız kaynağında muayene payı (muayeneGun) ek bekleme olur */
    const gun = (r.bag || []).some(([q]) => fasonMu(q)) ? +x.muayeneGun || 0 : +x.gun;
    if (!(gun > 0)) continue;
    if (!u.emreOzel) {
      u = Object.assign({}, u, { id: u.id + '#' + sid, emreOzel: true, rota: u.rota.map(y => Object.assign({}, y)) });
      D.urunler = [...D.urunler, u]; urun.set(u.id, u); s.urun = u.id;
    }
    const i = u.rota.findIndex(y => String(y.k) === k), fk = 'f' + k, fid = '~' + u.id + '.' + fk;
    D.fasoncular = [...(D.fasoncular || []), { id: fid, ad: 'fason', hemen: true, sureGun: gun, kapasite: null, cikisGunleri: GUNLER.slice() }];
    u.rota.splice(i, 0, { k: fk, ad: 'fason', bag: (u.rota[i].bag || []).map(b => b.slice()), aile: '', fason: fid, tezgahlar: [] });
    u.rota[i + 1] = Object.assign({}, u.rota[i + 1], { bag: [[fk, 'b']] });
  }
}
/* 1888 b: kişiye yerleşen adım (rotada kişi ya da makinesiz istasyon) motorda kişinin "el tezgâhında" dizilir. Her aday kişiye kendi
   vardiyasıyla çalışan bir tezgâh kurulur; kimliği makine kimlikleriyle çakışmasın diye "kisi-" önekini taşır. Personel kısıtı açıksa
   tezgâhın tek operatörü o kişidir: motorun kişi paylaştırması (kisiDagit) kişiyi aynı saatte hem makinede hem el işinde göstermez,
   devamsızlığı da sayar. Kısıt kapalıysa (opOran 0) tezgâh kişinin vardiyasıyla çalışır, kişinin el işleri yine üst üste binmez (4840). Adımın adayları istekteki kişilerdir;
   süre emirdeki (emirAdimYerleri) ya da rotadaki ayar ve parça başı süredir. Adım bulunamazsa aday eklenmez: motor onu yerleştiremez, nedeni döner.
   Ek adımlardan ve fason beklemelerinden önce koşar: ürünün adım dizisi rotadaki sırasıyla durur. */
const kisiTezgahi = id => 'kisi-' + id;
/* 4300: el işi kendi istasyonunun iş merkezi ve kişinin vardiyası açıkken dizilir. Adımın istasyonu emirdekidir (emirAdimYerleri), yoksa rotadakidir;
   istasyonsuz kişi adımı kişinin eski tezgâhındadır (kisi-<kişi>). Girdi (girdi.js rrCevir) kişinin yetkin olduğu her insanlı istasyonda
   tezgâh kurmuştur: ilk istasyondaki kisi-<kişi>, ötekiler kisi-<kişi>-<istasyon>. Kurulmamışsa (kişi o istasyonda yetkin değil, okuma yok)
   burada kurulur: haftası istasyonun bir tezgâhınınkidir, yoksa atölyenin takvimi. Dönen işlev anahtar ve kişiden tezgâhı verir. */
function kisiTezgahlariniEkle(k, D, istek, opOf, emirler) {
  const kuyruk = istek.kisiKuyruklari || [];
  const yerler = new Map();
  const kisiYeri = (a, kisiId) => { const x = yerler.get(a + '@' + kisiId); return x === undefined ? kisiTezgahi(kisiId) : x; };
  if (!kuyruk.length && !(istek.kisiSabitleri || []).length) return kisiYeri;
  const adaylar = new Map((istek.kisiAdaylari || []).map(x => [x.anahtar, x.kisiIdler]));
  const kisitli = (D.tezgahlar || []).some(m => +m.opOran > 0);
  const personel = new Map((D.personel || []).map(p => [String(p.id), p]));
  D.tezgahlar = (D.tezgahlar || []).slice();
  const emir = new Map(((k && k.orders) || []).map(o => [String(o.id), o]));
  const sip = new Map((D.siparisler || []).map(s => [String(s.id), s]));
  const urun = new Map((D.urunler || []).map(u => [u.id, u]));
  const yer = new Map(emirAdimYerleri(k, emirler).map(x => [x.sid + '|' + x.i, x.y]));
  const sayi = x => x == null || x === '' || !isFinite(+x) ? null : +x;
  const adimOf = a => {
    const id = opOf[a]; if (!id) return null;
    const n = id.lastIndexOf('.'), sid = id.slice(0, n), key = id.slice(n + 1), s = sip.get(sid), o = emir.get(sid);
    const u = s && urun.get(s.urun), i = u ? (u.rota || []).findIndex(r => String(r.k) === key) : -1;
    if (!u || i < 0) return null;
    const t = rotaAdimlari(k, o ? o.itemId : String(s.urun).split('#')[0])[i] || null;
    const y = yer.get(sid + '|' + i);
    const ist = y && y.stationId != null ? String(y.stationId) : t && t.stationId != null ? String(t.stationId) : null;
    return { u, i, t, y, ist };
  };
  const tezgahKur = (kisiId, ist) => {
    const on = kisiTezgahi(kisiId), var_ = id => D.tezgahlar.find(t => String(t.id) === id);
    if (ist === null) { if (var_(on)) return on; }
    else {
      const x = D.tezgahlar.find(t => String(t.id) === on + '-' + ist || (String(t.id) === on && String(t.grup) === ist));
      if (x) return String(x.id);
    }
    const m = ist === null ? on : on + '-' + ist;
    if (var_(m)) return m;
    const p = personel.get(String(kisiId)), vardiyasi = y => (p ? kisiVardiyasi(y === D ? null : y, p) : ''), vardiyali = duzenleri(D).some(y => !!vardiyasi(y)), bagli = kisitli && vardiyali;
    const kendi = y => (!vardiyali ? (y.vardiyalar || []).map(v => v.id) : vardiyasi(y) ? [vardiyasi(y)] : []);
    const ayni = ist === null ? null : D.tezgahlar.find(t => String(t.grup) === ist && t.hafta);
    D.tezgahlar.push({ id: m, ad: (p && p.ad) || m, grup: m, vardiyalar: kendi(D), opOran: bagli ? 1 : 0, verim: 1, ucret: null, ucretIst: null,
      ...(ayni ? { hafta: ayni.hafta } : {}) });
    for (const y of duzenleri(D)) if (y !== D && y.tezgahlar) { const h = ayni && tezgahDuzeni(y, ayni).hafta; y.tezgahlar[m] = { ...(h ? { hafta: h } : {}), vardiyalar: kendi(y) }; }
    if (bagli) p.makineler = [...(p.makineler || []), m];
    return m;
  };
  const yerKur = (a, kisiId, ist) => { const m = tezgahKur(kisiId, ist); yerler.set(a + '@' + kisiId, m); return m; };
  const sureOf = ({ t, y }) => ({ ayar: sayi(y && y.setup) ?? sayi(t.setup) ?? 0, cevrim: sayi(y && y.cycle) ?? sayi(t.cycle) });
  /* 4880: yeri sabit kişi adımının süresi de motora verilir; akışlı ardılı ilk devir partisini ondan okur, yoksa bütün partiyi bekler */
  for (const x of istek.kisiSabitleri || []) {
    const d = adimOf(x.anahtar), m = yerKur(x.anahtar, x.kisiId, d ? d.ist : null);
    if (!d || !d.t || d.u.rota[d.i].fason || (d.u.rota[d.i].tezgahlar || []).length) continue;
    const { ayar, cevrim } = sureOf(d);
    if (cevrim !== null) d.u.rota[d.i] = Object.assign({}, d.u.rota[d.i], { tezgahlar: [{ id: m, ayar, cevrim }] });
  }
  for (const q of kuyruk) for (const a of q.anahtarlar) {
    const d = adimOf(a);
    const kimler = [...new Set([String(q.kisiId), ...(adaylar.get(a) || [q.kisiId]).map(String)])];
    for (const x of kimler) yerKur(a, x === String(q.kisiId) ? q.kisiId : x, d ? d.ist : null);
    if (!d || d.u.rota[d.i].fason || !d.t) continue;
    const { u, i } = d, { ayar, cevrim } = sureOf(d);
    if (cevrim === null) continue;
    let secilen = kimler;
    /* 1952 (1955 a): paralel bölünen adımın rotadaki kişileri girdi.js'te ekipten kurulmuştur (ekipte iki kişi yoksa istasyonun bütün
       kişileri); adaylar onlarla daraltılır, en az iki kişi kalmazsa plan modülünün adayları geçerlidir. */
    if (u.rota[i].bol) {
      const rotada = new Set((u.rota[i].tezgahlar || []).map(t => String(t.id)));
      const e = secilen.filter(x => rotada.has(kisiYeri(a, x)));
      if (e.length >= 2) secilen = e;
    }
    u.rota[i] = Object.assign({}, u.rota[i], { tezgahlar: secilen.map(x => ({ id: kisiYeri(a, x), ayar, cevrim })) });
  }
  return kisiYeri;
}
function kuyrukMakineleriniEkle(k, D, istek, opOf) {
  const emir = new Map(((k && k.orders) || []).map(o => [String(o.id), o]));
  const urun = new Map((D.urunler || []).map(u => [u.id, u]));
  /* 1476-D: alt düğüm siparişi emir listesinde yoktur; ürünü siparişindendir */
  const sip = new Map((D.siparisler || []).filter(s => s.dugum).map(s => [String(s.id), s]));
  for (const q of istek.kuyruklar) for (const a of q.anahtarlar) {
    const id = opOf[a]; if (!id) continue;
    const n = id.lastIndexOf('.'), o = emir.get(id.slice(0, n)), ds = sip.get(id.slice(0, n)), u = o ? urun.get(o.itemId) : ds && urun.get(ds.urun), key = id.slice(n + 1);
    const r = u && (u.rota || []).find(x => String(x.k) === key);
    if (!r || r.fason || !(r.tezgahlar || []).length) continue;
    const m = String(q.makineId);
    if (!r.tezgahlar.some(t => String(t.id) === m)) r.tezgahlar = [...r.tezgahlar, Object.assign({}, r.tezgahlar[0], { id: m })];
  }
}
/* 2215: makine kuyruğundaki işin adayı plan modülünde makinedir (rotada makineye bağlı adım, makinesi insanlı istasyonda olsa da); motor
   o işi kişinin el tezgâhına koyarsa sunucu yeri reddeder. Girdi ise insanlı istasyonun kişilerini adaya ekler: bu iş için kişi tezgâhları
   çıkar, kuyruğun makinesi aday kalır. Ürünün rotası öteki emirlerle ortaktır (aynı adım başka emirde kişi kuyruğunda olabilir), değişiklik
   emre özel kopyadadır. */
function kuyruktanKisiTezgahiniCikar(D, istek, opOf) {
  const urun = new Map((D.urunler || []).map(u => [u.id, u]));
  const sip = new Map((D.siparisler || []).map(s => [String(s.id), s]));
  for (const q of istek.kuyruklar) for (const a of q.anahtarlar) {
    const id = opOf[a]; if (!id) continue;
    const n = id.lastIndexOf('.'), sid = id.slice(0, n), key = id.slice(n + 1), s = sip.get(sid);
    let u = s && urun.get(s.urun);
    const i = u ? (u.rota || []).findIndex(r => String(r.k) === key) : -1;
    if (i < 0 || u.rota[i].fason) continue;
    const tz = u.rota[i].tezgahlar || [], kisi = t => String(t.id).startsWith('kisi-');
    if (!tz.some(kisi)) continue;
    const m = String(q.makineId), kalan = tz.filter(t => !kisi(t));
    if (!kalan.some(t => String(t.id) === m)) kalan.push(Object.assign({}, kalan[0] || tz[0], { id: m }));
    if (!u.emreOzel) {
      u = Object.assign({}, u, { id: u.id + '#' + sid, emreOzel: true, rota: u.rota.map(r => Object.assign({}, r)) });
      D.urunler = [...D.urunler, u]; urun.set(u.id, u); s.urun = u.id;
    }
    u.rota[i] = Object.assign({}, u.rota[i], { tezgahlar: kalan });
  }
}
/* Motorun saat ekseni dakikadır, plan modülünün anları saniyelidir. Sabit işin bitişi ve çalışan adımın sayım anı dakikanın sonuna
   yuvarlanır: ardılı, plan modülünün gördüğü bitişten önce başlamaz (sıra denetimi saniyeyle yapılır). */
function dakikaSonu(an) {
  const t = Date.parse(an); if (!isFinite(t)) return an;
  return new Date(Math.ceil(t / 60000) * 60000).toISOString();
}
