// @ts-check
/* ---------- Çalışma planı, plan modülünün diliyle (499 a, 503 a, 505 a, 506 a) ----------
   Planlama sayfasının çalışma planı (S.plan.ops) motorun işlem kimlikleriyle (sipariş.k) tutulur; plan modülü işi "emir no|OP no" ile bilir.
   Çeviri sayfanınkidir (zz40 soKuyruklari): kayıt sunucunun emir, ürün ve rotasıyla tamamlanır (sunucuKaydi), kimlik tmiIslemler'den.
   Girdi planlama çalışması ucunun birleştirdiğidir (girdiKur); hiçbir şey yazılmaz. Saatler planın ekseninde, başlangıç günü D.meta.baslangic.
   Dönen: { ayar, baslangic, guncel, kimlik, ops, ekMesai, ekAdimlar, cikarilan, cikanSuren } ya da çalışma yoksa null. ayar: planlamacının elle ayarları, kimlik
   ile aynı rotanın anahtarlarıyla (5557: kayıttakiler eski rotanın olabilir). kimlik: işlem kimliği -> anahtar (sunucuda karşılığı olanlar).
   ops: çalışmada plan yoksa null; varsa her işlem { id, m, S, C, bitti } (m metin: tezgâh kimliği, fason '@...'). guncel: plan, çalışmanın
   güncel verisiyle çözülmüş (sayfanın planGuncel'i). ekMesai (507 2 a): çalışmanın ek vardiyaları { m, gun, vardiya } (gün planın ekseninde,
   başlangıç gününden; vardiya kimliği metin). ekAdimlar (4744): ek adımların Kokpit'teki başlangıcı. cikarilan (5388): planlamacının
   plandan çıkardığı emirlerin başlamamış adımları, birlikte çıktıkları en üstteki emrin numarasıyla; planda eski yeri dursa da ops'a girmez.
   cikanSuren: çıkarılmış emrin planda yeri olmayan ama artık başlamış adımları. */
function sunucuCalismaPlani(calisma, kayit, kaynak, bugun) {
  const g = girdiKur(calisma, kayit, kaynak, bugun);
  if (!g) return null;
  const S = g.S, D = S.D;
  const durum = kaynak && kaynak.durum ? kaynak.durum : null;
  const k = durum ? sunucuKaydi(kayit, durum, D, bugun) : (kayit && kayit.items ? kayit : TMI_BOS_KAYIT);
  const kimlik = {};
  for (const [a, id] of Object.entries(tmiIslemler(k, D))) kimlik[id] = a;
  const emri = id => id.slice(0, id.lastIndexOf('.')), cikan = id => cikarildiMi(g.st, emri(id), id), isleri = Object.entries(kimlik);
  const emirNo = e => { const x = isleri.find(([id]) => emri(id) === e); return x ? x[1].slice(0, x[1].lastIndexOf('|')) : String(e); };
  const P = S.plan && S.plan.ops ? S.plan.ops : null;
  const ops = P ? Object.entries(P).filter(([id, r]) => r && isFinite(r.S) && isFinite(r.C) && !cikan(id))
    .map(([id, r]) => ({ id, m: String(r.m == null ? '' : r.m), S: r.S, C: r.C, bitti: !!r.done, ...(r.act ? { basladi: true } : {}), ...(r.ufukDisi > 0 ? { ufukDisi: r.ufukDisi } : {}), ...(Array.isArray(r.takim) && r.takim.length ? { takim: r.takim } : {}),
      /* 3681 (Risk N1): canlıya giden pay adedi sayılan + kalan'dır (fazla sayım payın kalanından düşülmüş); elenenPay: kalanı 0'a inip plandan çıkan başlamamış pay sayısı */
      ...(r.pay && r.pay.kalan != null ? { payAdet: (+r.pay.sayilan || 0) + r.pay.kalan } : {}), ...(r.elenenPay > 0 ? { elenenPay: r.elenenPay } : {}) })) : null;
  const ekMesai = (S.ekMesai || []).filter(e => e && Number.isInteger(e.gun)).map(e => ({ m: String(e.m == null ? '' : e.m), gun: e.gun, vardiya: String(e.vardiya == null ? '' : e.vardiya), ...(e.personel == null ? {} : { personel: String(e.personel) }) }));
  return { ayar: { locks: S.locks, elleBol: S.elleBol, w: S.w }, baslangic: D.meta.baslangic, guncel: !!S.plan && S.plan.dataVer === S.dataVer, kimlik, ops, ekMesai, ekAdimlar: (S.ekAdimlar || []).filter(e => !cikanEkAdim(g.st, e)).map(e => ({ anahtar: e.anahtar, S: e.from })),
    cikarilan: [...isleri.filter(([id]) => cikan(id)).map(([id, a]) => ({ anahtar: a, aile: emirNo(g.st.cikarilan[emri(id)]) })),
      ...(S.ekAdimlar || []).filter(e => cikanEkAdim(g.st, e)).map(e => ({ anahtar: e.anahtar, aile: emirNo(g.st.cikarilan[e.sip]) }))],
    cikanSuren: isleri.filter(([id]) => g.st.cikarilan && Object.hasOwn(g.st.cikarilan, emri(id)) && !cikan(id) && !(P && P[id])).map(([, a]) => a) };
}
