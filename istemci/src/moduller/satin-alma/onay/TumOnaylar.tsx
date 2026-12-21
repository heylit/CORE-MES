import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CokSatir, FiltreCipleri, IsaretKutusu, OnayPenceresi, Rozet, Tablo, useIzgaraListesi, type SiraDegeri, type Sutun } from '../../../ortak/arayuz/index.ts';
import { approvalState, awardTotals, awardedQuoteFor, requiredApprover, supName } from '../merkez/calc.ts';
import { kararVeren } from '../merkez/onaylayan.ts';
import { S, nameOf } from '../merkez/store.ts';
import type { RequestItem } from '../merkez/tipler.ts';
import { addDays, todayStr } from '../merkez/util.ts';
import { gecmisSuz, onayGecmisi, type OnayDurumu, type OnayGecmisiSatiri, type OnayTuru } from './gecmis.ts';
import { kendiSatiri, onaylaGorunur, satirKarari, satirKarariVerilir, type SatirSonucu } from './satir-karari.ts';
import { KENDI_ONAYI_METNI, KENDI_TALEBI_METNI, kararFirmalari } from '../merkez/karar-onayi.ts';
import { islemSutunu } from '../ekran/islem-sutunu.tsx';
import { talepOnayiAdresi } from '../talep/eylem-adresi.ts';
import './onay.css';

const TUR_ADI: Record<OnayTuru, string> = { talep: 'Talep onayı', karar: 'Karar onayı', siparis: 'Sipariş onayı', degisiklik: 'Sipariş değişikliği' };
const DURUM: Record<OnayDurumu, { ad: string; ton: 'uyari' | 'tamam' | 'hata' }> = {
  bekliyor: { ad: 'Bekliyor', ton: 'uyari' }, onaylandi: { ad: 'Onaylandı', ton: 'tamam' }, reddedildi: { ad: 'Reddedildi', ton: 'hata' },
};
type Donem = '30' | '90' | '365' | 'hepsi';
const DONEMLER: readonly { deger: Donem; baslik: string }[] = [
  { deger: '30', baslik: 'Son 30 gün' }, { deger: '90', baslik: '90 gün' }, { deger: '365', baslik: '1 yıl' }, { deger: 'hepsi', baslik: 'Tümü' },
];
const tl = (t: number | null) => (t === null ? null : `${t.toLocaleString('tr-TR', { maximumFractionDigits: 0 })} TL`);
const zaman = (ms: number) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const gunFarki = (a: number, b: number) => Math.max(0, Math.round((b - a) / 86_400_000));

const durumMetni = (s: Pick<OnayGecmisiSatiri, 'durum' | 'dortGozsuz' | 'kendi'>): string => `${DURUM[s.durum].ad}${s.dortGozsuz === true ? ' (dört gözsüz)' : ''}${s.kendi === true ? ' (kendi onayı)' : ''}`;
const kararKisisi = (s: Pick<OnayGecmisiSatiri, 'kararVerenAdi' | 'vekaletenAdi'>): string | null =>
  (s.kararVerenAdi === null ? null : kararVeren({ name: s.kararVerenAdi, vekaleten: s.vekaletenAdi }));

function kararMetni(s: OnayGecmisiSatiri, simdi: number): string {
  if (s.karar !== null) return s.gonderim === null ? zaman(s.karar) : `${zaman(s.karar)} (${gunFarki(s.gonderim, s.karar)} gün)`;
  return s.gonderim === null ? 'Bekliyor' : `${gunFarki(s.gonderim, simdi)} gündür bekliyor`;
}

// 4454: her satır bir kalem. Onayın (talebin) alanları her satırda yazılır: süzme, sıralama ve CSV satır başına doğru kalır.
// Kalemi olmayan onay tek satırdır. Kararda kalemin seçilen teklifi, birim fiyatı ve tutarı (KDV hariç TL) yazılır.
interface KalemBilgisi { kalem: RequestItem | null; tedarikci: string | null; birimTL: number | null; tutar: number | null; diger: { ad: string; tutar: number } | null }
// `anahtar` onayındır (satır kararı onu kullanır); `satir` tablo satırının anahtarıdır.
type Satir = OnayGecmisiSatiri & { satir: string; k: KalemBilgisi };

function kalemlere(s: OnayGecmisiSatiri): Satir[] {
  const r = S.requests[s.talepId];
  const bos = { kalem: null, tedarikci: null, birimTL: null, tutar: null, diger: null };
  if (!r || r.items.length === 0) return [{ ...s, satir: s.anahtar, k: bos }];
  const ev = s.tur === 'talep' ? null : awardTotals(r)?.ev ?? null;
  return r.items.map((kalem) => {
    const qid = ev ? awardedQuoteFor(r, kalem.id) : null;
    const x = qid ? ev?.all.find((e) => e.q.id === qid) : undefined;
    const satir = x?.c.lines[kalem.id];
    const tutar = satir && x ? satir.line * x.c.unitTRY : null;
    // Kalemde seçilen dışındaki en ucuz değerlendirmeye giren teklif (Karşılaştırma sütunu).
    const digerleri = (ev?.elig ?? []).filter((y) => y.q.id !== qid).flatMap((y) => { const l = y.c.lines[kalem.id]; return l ? [{ ad: supName(y.q), tutar: l.line * y.c.unitTRY }] : []; });
    const diger = digerleri.reduce<{ ad: string; tutar: number } | null>((a, b) => (a === null || b.tutar < a.tutar ? b : a), null);
    return { ...s, satir: `${s.anahtar}:${kalem.id}`, k: { kalem, tedarikci: x ? supName(x.q) : null, tutar, birimTL: tutar !== null && kalem.qty ? tutar / kalem.qty : null, diger } };
  });
}
const miktar = (k: RequestItem) => (k.qty === null ? null : `${k.qty.toLocaleString('tr-TR')} ${k.unit}`);

function gerekenOnay(s: OnayGecmisiSatiri): string | null {
  if (s.durum !== 'bekliyor' || s.tutar === null || s.tur === 'talep') return null;
  const l = requiredApprover(s.tutar);
  return l ? (l.rolAdi ?? l.role) : null;
}

const talebi = (s: OnayGecmisiSatiri) => S.requests[s.talepId];
const tl2 = (t: number | null) => (t === null ? null : `${t.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`);

const yuzde = (a: number, b: number) => `%${String(Math.round((Math.abs(a - b) / b) * 100))}`;
// 4454: kalemde seçilen teklif, öteki en ucuz teklifle karşılaştırılır; çoğu onay içeri girmeden verilir.
export function karsMetni(k: KalemBilgisi): string | null {
  if (k.tutar === null) return null;
  if (k.diger === null) return 'Tek teklif';
  return k.tutar <= k.diger.tutar ? `En ucuz; sonraki teklif +${yuzde(k.diger.tutar, k.tutar)}` : `Daha ucuzu var: ${k.diger.ad} ${yuzde(k.tutar, k.diger.tutar)} ucuz`;
}
// 4539: tek satırda rozet ve fark; daha ucuz firmanın adı ipucunda ve CSV'de.
function karsHucresi(k: KalemBilgisi) {
  if (k.tutar === null) return null;
  if (k.diger === null) return <Rozet ton="bilgi">Tek teklif</Rozet>;
  const ucuzu = k.tutar > k.diger.tutar;
  return (
    <span className="sa-onay-kars" title={karsMetni(k) ?? undefined}>
      <Rozet ton={ucuzu ? 'uyari' : 'tamam'}>{ucuzu ? 'Ucuzu var' : 'En ucuz'}</Rozet>
      <span className="sa-onay-fark">{ucuzu ? `${yuzde(k.tutar, k.diger.tutar)} pahalı` : `sonraki +${yuzde(k.diger.tutar, k.tutar)}`}</span>
    </span>
  );
}

// 4539: her bilgi kendi sütununda, hücre tek satır (kalemin altında miktar yazılmaz). Sık bakılanlar önde: talep, kalem, miktar,
// firma, tutar, durum, karşılaştırma; ötekiler sağda, İşlem sonda (4547).
function sutunlar(simdi: number, kararAc: (s: OnayGecmisiSatiri, sonuc: SatirSonucu) => void, ilkMi: (s: Satir) => boolean, ac: (s: OnayGecmisiSatiri) => void): Sutun<Satir>[] {
  return [
    // Telefon kartının başlığı bu hücredir: hangi kalemin satırı olduğu başlıkta görünür.
    { anahtar: 'no', baslik: 'Talep', sirala: true, mono: true, kirilmaz: true, sabit: 'sol', csv: (s) => s.talepNo, suzgecMetni: (s) => `${s.talepNo} ${talebi(s)?.rfqNo ?? ''} ${s.baslik}`,
      hucre: (s) => (
        <span className="sa-onay-no-kap">
          <span className="sa-onay-no">{s.talepNo}</span>
          <span className="sa-onay-kart-kalem">{s.k.kalem?.name ?? s.baslik}</span>
        </span>
      ) },
    { anahtar: 'kalem', baslik: 'Kalem', kes: true, kartta: false, csv: (s) => s.k.kalem?.name ?? s.baslik, suzgecMetni: (s) => s.k.kalem?.name ?? s.baslik,
      hucre: (s) => s.k.kalem?.name ?? s.baslik },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, csv: (s) => (s.k.kalem ? miktar(s.k.kalem) : null), hucre: (s) => (s.k.kalem ? miktar(s.k.kalem) : null) },
    // 4465: uzun firma unvanı tabloyu yana uzatmasın; tek satırda kısalır, tam adı ipucunda.
    { anahtar: 'firma', baslik: 'Seçilen firma', kes: true, kartta: true, kartTamSatir: true, csv: (s) => s.k.tedarikci, hucre: (s) => s.k.tedarikci },
    // Başlık kısa: 1280'de Durum ilk ekranda kalsın; KDV hariç olduğu ipucunda ve onayın içinde yazılı.
    { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, sirala: true, csv: (s) => (s.k.tutar === null ? null : String(Math.round(s.k.tutar))), hucre: (s) => (s.k.tutar === null ? null : <span title="KDV hariç">{tl(s.k.tutar)}</span>) },
    // 4585: Durum Karşılaştırma'dan önce; 1280'de sağa yapışık İşlem sütununun altında kalmasın. İkinci rozet (4577) alt satıra iner.
    { anahtar: 'durum', baslik: 'Durum', kartRozet: true, suzgecMetni: (s) => DURUM[s.durum].ad, csv: (s) => durumMetni(s),
      hucre: (s) => <span className="sa-onay-durum">{<Rozet ton={DURUM[s.durum].ton}>{DURUM[s.durum].ad}</Rozet>}{s.dortGozsuz === true && <Rozet ton="uyari">Dört gözsüz</Rozet>}{s.kendi === true && <Rozet ton="uyari">Kendi onayı</Rozet>}</span> },
    { anahtar: 'kars', baslik: 'Karşılaştırma', kirilmaz: true, kartta: true, csv: (s) => karsMetni(s.k), hucre: (s) => karsHucresi(s.k) },
    { anahtar: 'birim-fiyat', baslik: 'Birim fiyat', hizala: 'sag', mono: true, kirilmaz: true, kartta: false, csv: (s) => (s.k.birimTL === null ? null : s.k.birimTL.toFixed(2)),
      hucre: (s) => (s.k.birimTL === null ? null : `${tl2(s.k.birimTL) ?? ''} / ${s.k.kalem?.unit || 'birim'}`) },
    { anahtar: 'ozellik', baslik: 'Özellik', kes: true, bossaGizle: true, kartta: false, csv: (s) => s.k.kalem?.spec || null, hucre: (s) => s.k.kalem?.spec || null },
    { anahtar: 'talep-eden', baslik: 'Talep eden', kes: true, kartta: true, kartTamSatir: true, csv: (s) => talebi(s)?.requester || null, hucre: (s) => talebi(s)?.requester || null },
    { anahtar: 'rfq', baslik: 'RFQ no', mono: true, kirilmaz: true, kartta: true, csv: (s) => talebi(s)?.rfqNo ?? null, hucre: (s) => talebi(s)?.rfqNo ?? null },
    { anahtar: 'tur', baslik: 'Tür', kirilmaz: true, kartta: true, csv: (s) => TUR_ADI[s.tur], hucre: (s) => TUR_ADI[s.tur] },
    { anahtar: 'karar-veren', baslik: 'Karar veren', kes: true, suzgecMetni: (s) => kararKisisi(s), csv: (s) => kararKisisi(s), hucre: (s) => kararKisisi(s) },
    { anahtar: 'gereken', baslik: 'Gereken onay', kes: true, bossaGizle: true, kartta: false, hucre: gerekenOnay },
    { anahtar: 'karar', baslik: 'Tarih', mono: true, kirilmaz: true, sirala: true, csv: (s) => (s.karar === null ? null : new Date(s.karar).toISOString()), hucre: (s) => kararMetni(s, simdi) },
    { anahtar: 'not', baslik: 'Not', kes: true, bossaGizle: true, hucre: (s) => s.not || null },
    // 4547: son sütun ortak İşlem; onay talebin bütünüdür, düğmeler yalnız onayın görünen ilk kalem satırında (4557 Talepler gibi).
    // 4665: talep onayı satırdan verilmez; "İncele ve onayla" talebin sayfasını açar (karar oradaki bantta, dönüş Onaylar).
    islemSutunu<Satir>((s) => (!ilkMi(s) || !satirKarariVerilir(s) ? []
      : s.tur === 'talep' ? [{ etiket: 'İncele ve onayla', simge: 'check' as const, ad: `İncele ve onayla: ${s.talepNo}`, yap: () => { ac(s); } }]
        : [
          ...(onaylaGorunur(s) ? [{ etiket: 'Onayla', simge: 'check' as const, ad: `Onayla: ${s.talepNo}`, yap: () => { kararAc(s, 'onay'); } }] : []),
          { etiket: 'Reddet', simge: 'x', ton: 'ret', ad: `Reddet: ${s.talepNo}`, yap: () => { kararAc(s, 'ret'); } },
        ])),
  ];
}
// Tutar sıralaması onayın toplamına göredir: aynı onayın kalemleri ayrılmaz.
const SIRA: Readonly<Record<string, (s: Satir) => SiraDegeri>> = {
  no: (s) => s.talepNo, tutar: (s) => s.tutar, karar: (s) => s.karar ?? s.gonderim,
};

// 4421, 4436 a: bekleyen ve verilmiş bütün onaylar tek tabloda (Onaylar sekmesi). Satırlar merkezin yüklediği taleplerden türer
// (yeni uç yok). Bekleyen satırda Onayla ve Reddet küçük pencereyle karar verir (onayın içine girmeden); satır tıklanınca tam
// ayrıntı açılır. Düğmeler son İşlem sütunundadır (4547). Varsayılan dönem son 30 gündür; bekleyen her zaman görünür.
export function TumOnaylar() {
  const git = useNavigate();
  const bugun = todayStr();
  const [durum, durumYaz] = useState<'hepsi' | OnayDurumu>('hepsi');
  const [donem, donemYaz] = useState<Donem>('30');
  const bas = donem === 'hepsi' ? '' : addDays(bugun, -Number(donem));
  const son = bugun;
  const [vekaleten, vekaletenYaz] = useState(false);
  const tum = onayGecmisi(Object.values(S.requests), {
    kararTutari: (r) => awardTotals(r)?.totalTRY ?? null,
    kararBekliyor: (r) => r.status === 'approval' && approvalState(r).state === 'pending',
    ad: nameOf,
  });
  const araliktaki = gecmisSuz(tum, { durum: 'hepsi', tur: 'hepsi', bas, son, yalnizVekaleten: vekaleten });
  const satirlar: Satir[] = (durum === 'hepsi' ? araliktaki : araliktaki.filter((s) => s.durum === durum)).flatMap(kalemlere);
  const [karar, kararYaz] = useState<{ s: OnayGecmisiSatiri; sonuc: SatirSonucu } | null>(null);
  const [not, notYaz] = useState('');
  const [gidiyor, gidiyorYaz] = useState(false);
  const [notHatasi, notHatasiYaz] = useState<string | undefined>(undefined);
  const kararAc = (s: OnayGecmisiSatiri, sonuc: SatirSonucu) => { notYaz(''); notHatasiYaz(undefined); kararYaz({ s, sonuc }); };
  const kararVer = () => {
    if (!karar || gidiyor) return;
    if (karar.sonuc === 'ret' && not.trim() === '') { notHatasiYaz('Ret nedeni zorunlu.'); return; }
    gidiyorYaz(true);
    void satirKarari(karar.s, karar.sonuc, not.trim()).then((ok) => { gidiyorYaz(false); if (ok) kararYaz(null); });
  };
  // Düğmeler onayın görünen ilk kalem satırında: süzme ilk kalemi gizlerse sonraki satıra geçer. Küme, hücreler çizilirken doludur.
  const ilkler = new Set<string>();
  // Talep onayı talebin sayfasında (4665); öteki onaylar merkezin onay ayrıntısında.
  const ac = (s: OnayGecmisiSatiri) => {
    void git(s.tur === 'talep' ? talepOnayiAdresi({ id: s.talepId }, 'onaylar') : `/satin-alma/onaylar?talep=${encodeURIComponent(s.talepId)}`);
  };
  const sut = sutunlar(Date.now(), kararAc, (s) => ilkler.has(s.satir), ac);
  const izgara = useIzgaraListesi<Satir>({ anahtar: 'sa-onaylar', sutunlar: sut, satirlar, siraDegeri: SIRA, degerListesi: true });
  const gorulen = new Set<string>();
  for (const s of izgara.satirlar) if (!gorulen.has(s.anahtar)) { gorulen.add(s.anahtar); ilkler.add(s.satir); }
  const sayi = (d: OnayDurumu) => araliktaki.filter((s) => s.durum === d).length;
  return (
    <section className="sa-onay-bolum" aria-label="Onaylar">
      <Tablo etiket="Onaylar" kip="kayit" izgara={izgara.izgara} sutunlar={sut} satirlar={izgara.satirlar} satirAnahtari={(s) => s.satir}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} bosMesaj="Bu süzgeçle onay yok."
        satirTuru={(s) => (ilkler.has(s.satir) ? 'sa-onay-ilk' : undefined)}
        satirSec={ac}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'onaylar' },
          sol: <FiltreCipleri etiket="Dönem" secenekler={DONEMLER} secili={donem} sec={donemYaz} />,
          sag: <IsaretKutusu etiket="Yalnız vekaleten" checked={vekaleten} onChange={(e) => { vekaletenYaz(e.target.checked); }} />,
          suzgec: { etiket: 'Durum', secili: durum, sec: (d) => durumYaz(d as 'hepsi' | OnayDurumu), secenekler: [
          { deger: 'hepsi', baslik: `Hepsi ${araliktaki.length}` }, { deger: 'bekliyor', baslik: `Bekliyor ${sayi('bekliyor')}` },
          { deger: 'onaylandi', baslik: `Onaylandı ${sayi('onaylandi')}` }, { deger: 'reddedildi', baslik: `Reddedildi ${sayi('reddedildi')}` }] } }} />
      <OnayPenceresi acik={karar !== null} baslik={karar ? `${TUR_ADI[karar.s.tur]}: ${karar.sonuc === 'onay' ? 'onayla' : 'reddet'}` : ''}
        onayMetni={karar?.sonuc === 'ret' ? 'Reddet' : 'Onayla'} tehlikeli={karar?.sonuc === 'ret'} yukleniyor={gidiyor}
        onayla={kararVer} vazgec={() => { kararYaz(null); }}>
        {karar && (
          <div className="sa-onay-pencere">
            <p className="sa-onay-pencere-ozet"><b>{karar.s.talepNo}</b> {karar.s.baslik}{karar.s.tutar !== null ? `, ${tl(karar.s.tutar) ?? ''}` : ''}</p>
            {karar.sonuc === 'onay' && kendiSatiri(karar.s) && (
              <p className="sa-onay-kendi" role="note">{karar.s.tur === 'talep' ? KENDI_TALEBI_METNI : `${KENDI_ONAYI_METNI} ${kararFirmalari(S.requests[karar.s.talepId] ?? { award: null, quotes: [] })}`.trim()}</p>
            )}
            <CokSatir etiket={karar.sonuc === 'ret' ? 'Ret nedeni' : 'Not'} required={karar.sonuc === 'ret'} rows={3} value={not}
              ipucu={karar.sonuc === 'ret' ? 'Gönderen görür.' : 'İsteğe bağlı.'} hata={notHatasi}
              onChange={(e) => { notYaz(e.target.value); notHatasiYaz(undefined); }} />
          </div>
        )}
      </OnayPenceresi>
    </section>
  );
}
