import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { DONUS_KONTROLLERI, DONUS_KONTROLU_ADLARI, FASON_TURLERI, FASON_TURU_ADLARI, KONTROL_BEKLEME_EN_COK_GUN, donusKontroluOku, fasonTuruVarsayilani } from '#paylasilan/fason-kontrol.ts';
import { Dugme, IsaretKutusu, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { miktar as miktarMetni, sayi, YOK } from '../bicim.ts';
import {
  operasyonKodu, adimYeriBasligi, adimYeriYaz, girisVarsayilani,
  seritKomsusu, seritteKaydir, adimBirlesen, adimCarpani, adimDali, adimGuncelle, adimOnculleri, adimSil, adimSurukle, akisKarti, bagimlilikYaz, BAGIMLILIK_SIRASI, birlesebilenDallar, birlesenYaz,
  adetBirimiMi, cevrimdeParca, cevrimdeParcaYaz, CEVRIMDE_PARCA_EN_COK, makineCevrimi, makineCevrimiYaz, cevrimToplami, DAL_HARFLERI, dalBilgileri, dalCarpaniYaz, dalEtiketi, dalYaz, kollariBirlestir, serbestDal, degisimOrani, fasonaCevir, fasonMu,
  girenTekrarIletisi, girenTekrari, hazirlikBolumu, hazirlikYaz, istasyonYaz, kartBasligi, katalogaDon, katalogdanFarkli, kucuk, malzemeMaliyetiSonucu, operasyonYaz, rotaEksikleri,
  beklemeYaz, birimliSure, ikiKezKontrolUyarisi, disKontroleCevir, disKontrolMu, sirali, statuNo, sureYaz, tasinanMalzeme, tuketilenAdimlar, TUR_ADI, turKisa,
  type Adim, type Malzeme,
} from './kurallar.ts';
import { AdimSartnameleri } from './AdimSartnameleri.tsx';
import { AdimEkipmani, useAdimEkipmanSayisi } from './AdimEkipmani.tsx';
import { AdimTalimati } from './AdimTalimati.tsx';
import { IlkParcaSatiri, ilkParcaOzeti, useAqlKurali, useIlkParcaDurumu } from './IlkParcaKaynagi.tsx';
import { HamOnerisi } from './HamOnerisi.tsx';
import { AdimSekmeleri, BAG_ADI, Bolme, AramaliSecimAlani, operasyonSecenekleri, SayiAlani, SecimAlani, SureAlani, type RotaEkrani, type Secim, SURE_EN_COK, useAdimSekmesi } from './ortak.tsx';
import { useRevizyonSartnameleri, useTalimatlar } from '../sartnameler/veri.ts';
import { HizliEkle, MalzemeListesi } from './MalzemeSecici.tsx';
import { AdimCiktisi } from './AdimCiktisi.tsx';
import { YeniRotaFormu } from './YeniRotaFormu.tsx';
import { SahibindeDuzenle } from '../kaynaklar/parcalar.tsx';

const BAG_ACIKLAMA = { bagimli: 'Önceki adım tamamen bitince başlar.', ortulu: 'Önceki adımdan belirli adet çıkınca başlar, akarak devam eder.', bagimsiz: 'Önceki adımı beklemez, paralel yapılır.' } as const;
const MALZEME_GIT_NOT = 'Listede olmayan malzeme Malzeme Kataloğu\'nda açılır; kart onaylanınca burada seçilebilir.';

// 4353: ana ürünün (mamul) kodu panelin her başlığında tekrarlanmaz; yalnız alt parçanın (YM) adımında hangi parçaya ait olduğu yazılır.
const sahipEtiketi = (sahip: { code: string; type: string }, ek = ''): string | undefined => {
  const kod = sahip.type === 'mamul' ? '' : sahip.code;
  return [kod, ek.trim()].filter((x) => x !== '').join(' / ') || undefined;
};

function Baslik({ baslik, etiket, ek, kapat }: { baslik: string; etiket?: string; ek?: ReactNode; kapat: () => void }) {
  return (
    <div className="tc-rr1-insp-hd">
      {etiket && <span className="tc-rr1-tag">{etiket}</span>}
      <b>{baslik}</b>
      {ek}
      <button type="button" className="tc-rr1-ib" onClick={kapat} aria-label="Paneli kapat" title="Paneli kapat (Esc)"><Simge ad="x" boyut="k" /></button>
    </div>
  );
}

function MalzemeGit() {
  const git = useNavigate();
  return (
    <Bolme baslik="Listede yok mu?">
      <p className="tc-rr1-ipucu">{MALZEME_GIT_NOT}</p>
      <Dugme tur="birincil" simge="plus" title="Yeni kart Malzeme Kataloğu'nda açılır" onClick={() => { void git('/malzemeler/yeni'); }}>
        Malzeme Kataloğu&apos;nda oluştur
      </Dugme>
    </Bolme>
  );
}

// Malzeme kartı salt okunur: kartın sahibi Malzeme Kataloğu'dir (bağlantı oraya).
function KartBilgisi({ r, m }: { r: RotaEkrani; m: Malzeme }) {
  const { duzen } = r;
  const maliyet = duzen.durum.maliyet;
  const birim = (id: string): number | null => {
    const g = maliyet?.malzeme[id];
    const n = g ? Number(g.birimMaliyet) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const uretilen = duzen.adimlar(m.id).length > 0;
  const sonuc = maliyet ? malzemeMaliyetiSonucu(m.id, duzen.adimlar, (id) => duzen.h.malzeme.get(id), birim) : null;
  const tutar = sonuc?.deger ?? null;
  return (
    <>
      <dl className="tc-rr1-ig">
        <div className="tc-rr1-genis"><dt>Ad</dt><dd>{m.name}</dd></div>
        <div><dt>Kod</dt><dd>{m.code}</dd></div>
        <div><dt>Birim</dt><dd>{m.unit ?? YOK}</dd></div>
        <div><dt>Tür</dt><dd>{TUR_ADI[m.type] ?? m.type}</dd></div>
        {r.yetki.maliyetOku && <div><dt>{uretilen ? 'Malzeme maliyeti' : 'Birim maliyet'}</dt><dd title={sonuc?.neden ?? undefined}>{tutar === null ? YOK : `${sayi(Math.round(tutar * 100) / 100)} ₺`}{sonuc?.neden ? <small> · {sonuc.neden}</small> : null}</dd></div>}
        <div><dt>Eldeki stok</dt><dd>{miktarMetni(m.stock, m.unit)}</dd></div>
        <div><dt>Minimum stok</dt><dd>{miktarMetni(m.min, m.unit)}</dd></div>
      </dl>
      <div className="tc-rr1-btnrow">
        <Dugme tur="ikincil" simge="tag" onClick={() => { r.git('items', m.id); }}>Malzemeler&apos;de aç</Dugme>
      </div>
    </>
  );
}

function UrunPaneli({ r, s, kapat }: { r: RotaEkrani; s: Extract<Secim, { tur: 'urun' }>; kapat: () => void }) {
  const m = r.duzen.h.malzeme.get(s.urunId);
  if (!m) return <BosPanel r={r} />;
  const ss = sirali(r.duzen.adimlar(m.id));
  const duzen = r.duzen.duzenlenebilir(m.id);
  return (
    <>
      <Baslik baslik={m.code} etiket={TUR_ADI[m.type] ?? m.type} kapat={kapat} />
      <Bolme baslik="Malzeme kartı"><KartBilgisi r={r} m={m} /></Bolme>
      {m.type !== 'ham' && (
        <Bolme baslik="Rota">
          {ss.length > 0 || r.duzen.gorulen(m.id) ? (
            <>
              <p className="tc-rr1-ipucu">Baz miktar 1 {m.unit ?? ''}: girenler, çıkanlar ile işlem ve değişim süreleri bu kadar çıktı için girilir.</p>
              <p className="tc-rr1-ipucu">{ss.length} adım, {ss.reduce((t, x) => t + x.ins.length, 0)} giren, {ss.reduce((t, x) => t + x.outs.length, 0)} çıkan.</p>
              <div className="tc-rr1-btnrow">
                {duzen && <Dugme tur="ikincil" simge="plus" onClick={() => { r.sec({ tur: 'adimEkle', urunId: m.id, sonraId: ss.at(-1)?.id ?? null }); r.paletAc(); }}>Adım ekle</Dugme>}
                {s.nid !== 'kok' && <Dugme tur="ikincil" onClick={() => { r.kokSec(m.id); }}>Ayrı şemada aç</Dugme>}
              </div>
            </>
          ) : (
            <>
              <p className="tc-rr1-ipucu">Bu {(TUR_ADI[m.type] ?? '').toLocaleLowerCase('tr-TR')} için rota yok; satın alınan parça gibi hesaplanır.</p>
              {duzen && <Dugme tur="birincil" onClick={() => { r.sec({ tur: 'adimEkle', urunId: m.id, sonraId: null }); r.paletAc(); }}>Rota oluştur</Dugme>}
            </>
          )}
        </Bolme>
      )}
    </>
  );
}

function UretimYeri({ r, s, a, duzen }: { r: RotaEkrani; s: { urunId: string }; a: Adim; duzen: boolean }) {
  const firmalar = r.duzen.durum.fasonFirms ?? [];
  const fason = fasonMu(a);
  const disKontrol = disKontrolMu(a);
  const firmasiz = fason && !a.fasonId;
  const op = r.duzen.h.op.get(a.opId);
  // 4360: dış muayene fasonun türüdür; ayrı "Dış kontrol" seçeneği yalnız eski (4298) adımda, çevrilebilsin diye görünür.
  const kontrolSecilir = disKontrol;
  const tur = a.fasonTuru ?? fasonTuruVarsayilani(op ? { grup: op.group ?? null } : undefined);
  const yaz = (f: (x: Adim) => Adim, metin: string) => { r.duzen.degistir(s.urunId, (l) => adimGuncelle(l, a.id, f), metin); };
  const bilinmeyen = fason && !!a.fasonId && !firmalar.some((f) => f.id === a.fasonId);
  const ic = !fason && !disKontrol;
  const iceAl = (x: Adim) => (disKontrolMu(x) ? disKontroleCevir(x, op, false) : fasonaCevir(x, null, op));
  // 4477: dönüşte kontrol boşsa GKK'dır; "Yalnız adet ve hasar" bilerek seçilir, o zaman kontrol beklemesi yoktur.
  const donus = donusKontroluOku(a.donusKontrolu);
  const ikiKez = ikiKezKontrolUyarisi(r.duzen.adimlar(s.urunId), a, (id) => r.duzen.h.op.get(id));
  return (
    <Bolme baslik="Nerede yapılır" ek="tc-rr1-depbox">
      <div className={`tc-rr1-depsel${kontrolSecilir ? '' : ' tc-rr1-depsel-2'}`}>
        <button type="button" className={`tc-rr1-depb${ic ? ' tc-rr1-on' : ''}`} aria-pressed={ic} disabled={!duzen} title="Atölyede, istasyonda yapılır."
          onClick={() => { if (!ic) yaz(iceAl, 'İç üretime alındı'); }}>
          <b>İç üretim</b>
        </button>
        <button type="button" className={`tc-rr1-depb${fason ? ' tc-rr1-on' : ''}`} aria-pressed={fason} disabled={!duzen} title="Fason firmada yapılır; termin gün olarak girilir."
          onClick={() => { if (!fason) yaz((x) => fasonaCevir(disKontrolMu(x) ? { ...x, kontrolDisi: false } : x, null, op, true), cevrimdeParca(a) > 1 ? `Dış üretime alındı; çevrimde parça ${String(cevrimdeParca(a))} → 1` : 'Dış üretime alındı'); }}>
          <b>Fason (dış)</b>
        </button>
        {kontrolSecilir && (
          <button type="button" className={`tc-rr1-depb${disKontrol ? ' tc-rr1-on' : ''}`} aria-pressed={disKontrol} disabled={!duzen}
            title="Kontrol atölye dışında ya da tedarikçide yapılır; bekleme gün olarak girilir."
            onClick={() => { if (!disKontrol) yaz((x) => disKontroleCevir(x, op, true), 'Dış kontrole alındı'); }}>
            <b>Dış kontrol (eski)</b>
          </button>
        )}
      </div>
      {fason && (
        <div className="tc-rr1-ig">
          <SecimAlani etiket="Fason türü" deger={tur} kapali={!duzen}
            secenekler={FASON_TURLERI.map((t) => ({ deger: t, baslik: FASON_TURU_ADLARI[t] }))}
            yaz={(v) => { const t = FASON_TURLERI.find((x) => x === v); if (t) yaz((x) => ({ ...x, fasonTuru: t }), FASON_TURU_ADLARI[t]); }} />
          <SecimAlani etiket="Fason firma" deger={a.fasonId ?? ''} kapali={!duzen} bos="Firma seçilmedi"
            secenekler={[...(bilinmeyen ? [{ deger: a.fasonId ?? '', baslik: `Fason firma #${a.fasonId ?? ''} (listede yok)` }] : []),
              ...firmalar.map((f) => ({ deger: f.id, baslik: `${f.code ? `${f.code} ` : ''}${f.name}` }))]}
            yaz={(v) => { yaz((x) => fasonaCevir(x, v || null, op, true), v ? 'Fason firma seçildi' : 'Fason firma kaldırıldı'); }} />
          <SayiAlani etiket="Termin (gün)" deger={a.terminGun} kapali={!duzen} yerTutucu="gün"
            yaz={(v) => { yaz((x) => ({ ...x, terminGun: v === null || v <= 0 ? null : Math.round(v) }), 'Termin değişti'); }} />
          <SecimAlani etiket="Dönüşte kontrol" deger={donus} kapali={!duzen}
            secenekler={DONUS_KONTROLLERI.map((d) => ({ deger: d, baslik: DONUS_KONTROLU_ADLARI[d] }))}
            yaz={(v) => {
              const d = DONUS_KONTROLLERI.find((x) => x === v);
              if (d) yaz((x) => ({ ...x, donusKontrolu: d, ...(d === 'adet_hasar' ? { kontrolBeklemeGun: null } : {}) }), `Dönüşte kontrol: ${DONUS_KONTROLU_ADLARI[d]}`);
            }} />
          {donus === 'gkk' && (
            <SayiAlani etiket="Kontrol için bekleme (gün)" deger={a.kontrolBeklemeGun ?? null} kapali={!duzen} yerTutucu="gün" enCok={KONTROL_BEKLEME_EN_COK_GUN} tamSayi pozitif
              yaz={(v) => { yaz((x) => ({ ...x, kontrolBeklemeGun: v === null || v <= 0 ? null : Math.min(KONTROL_BEKLEME_EN_COK_GUN, Math.round(v)) }), 'Kontrol beklemesi değişti'); }} />
          )}
          {ikiKez !== null && <p className="tc-rr1-warnbox tc-rr1-genis" role="status">{ikiKez}</p>}
          {firmasiz && (
            <p className="tc-rr1-warnbox tc-rr1-genis" role="status">
              Fason firma seçilmedi. Rota böyle kaydedilir ve onaya gider; emir "firma bekleniyor" olarak açılır, firmayı satın alma siparişte seçer.
              {firmalar.length === 0 && ' Fason işaretli firma yok: Müşteri ve Tedarikçi sayfasında firmayı fason işaretleyin.'}
            </p>
          )}
          <p className="tc-rr1-ipucu tc-rr1-genis">
            İş firmada yapılır: istasyon, makine ve süre girilmez; firmanın teslim süresi gün olarak yazılır.
            {' '}Açılmış emirde bu adım, başlamadan önce emrin kendisinde de değiştirilebilir.
          </p>
        </div>
      )}
      {fason && (
        <p className="tc-rr1-ipucu tc-rr1-genis">
          {tur === 'muayene' ? 'Parça firmada muayene edilir (NDT, CMM, sertlik vb.). ' : 'Parça firmada işlenir. '}
          {donus === 'gkk'
            ? 'Dönüş karantinaya girer; Kalite Merkezi GKK kararı verir, sonraki adıma yalnız kabul edilen geçer. Ayrı GKK operasyonu eklemeyin. '
            : 'Dönüş yalnız adet ve hasar kontrolüyle serbest girer. '}
          Firmada muayene gerekiyorsa muayene operasyonunu Fason seçip türünü &quot;Dış muayene&quot; yapın.
        </p>
      )}
      {disKontrol && (
        <div className="tc-rr1-ig">
          <SayiAlani etiket="Bekleme (gün)" deger={a.terminGun} kapali={!duzen} yerTutucu="gün"
            yaz={(v) => { yaz((x) => ({ ...x, terminGun: v === null || v <= 0 ? null : Math.round(v) }), 'Bekleme değişti'); }} />
          <p className="tc-rr1-ipucu tc-rr1-genis">
            Kontrol atölye dışında ya da tedarikçide yapılır: istasyon, makine ve süre girilmez. Plan bu adımı gün beklemesi sayar; boşsa
            fasonun varsayılan günü kullanılır. Adım Kalite Merkezi kararıyla kapanır.
          </p>
        </div>
      )}
    </Bolme>
  );
}

function AdimDuzeni({ r, s, kapat }: { r: RotaEkrani; s: Extract<Secim, { tur: 'adim' }>; kapat: () => void }) {
  const { duzen: dz } = r;
  const { bildir } = useBildirim();
  const { h } = dz;
  const liste = sirali(dz.adimlar(s.urunId));
  const a = liste.find((x) => x.id === s.adimId) ?? liste.find((x) => x.seq === s.seq && x.id.startsWith('o'));
  const sahip = h.malzeme.get(s.urunId);
  const sekme = useAdimSekmesi();
  const gorulen = dz.gorulen(s.urunId);
  const sartnameler = useRevizyonSartnameleri(gorulen ? Number(gorulen.id) : null);
  const ekipmanSay = useAdimEkipmanSayisi(gorulen, a?.opNo ?? null);
  const talimat = useTalimatlar(Number(s.urunId), a?.opNo ?? null, gorulen ? Number(gorulen.id) : null);
  const ilkParca = useIlkParcaDurumu(Number(s.urunId), a?.opNo ?? null, a?.ilkParca);
  const aqlKurali = useAqlKurali(Number(s.urunId), a?.opNo ?? null);
  // Çevrimde parçası yeni değişen adım: işlem / adet korunduğu söylenir; başka adıma geçince düşer.
  const [kDegisenAdim, kDegisenAdimYaz] = useState<string | null>(null);
  // 3844 a: yatay hatta ayrıntı hattın altındadır; adım seçilince başlığı görünmüyorsa sayfa, hat ve başlık birlikte görünecek kadar kayar.
  const hatli = r.hatli;
  useEffect(() => {
    if (!hatli) return;
    const el = document.getElementById('tc-rr1-duzen');
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const k = el.getBoundingClientRect();
    if (k.top >= 0 && k.top < window.innerHeight * 0.6) return;
    // 4523: düzenlerken hattın üstünde seçili adımın hızlı satırı vardır; sayfa onu üste alacak kadar kayar (hızlı satır, hat ve
    // sığdığı kadar panel başlığı birlikte görünür). Hızlı satır yoksa eski davranış.
    const hizli = document.querySelector<HTMLElement>('[data-parca="hizli-satir"]');
    if (hizli && typeof hizli.scrollIntoView === 'function') { hizli.scrollIntoView({ block: 'start' }); return; }
    el.scrollIntoView({ block: k.height < window.innerHeight ? 'end' : 'start' });
  }, [hatli]);
  if (!a || !sahip) return <BosPanel r={r} />;
  const kDegisti = kDegisenAdim === a.id;
  const kDegistiYaz = (v: boolean) => { kDegisenAdimYaz(v ? a.id : null); };
  const idx = liste.indexOf(a);
  const son = idx === liste.length - 1;
  const duzen = dz.duzenlenebilir(s.urunId);
  const op = h.op.get(a.opId);
  const ist = a.stationId ? h.istasyon.get(a.stationId) : undefined;
  const im = ist ? h.isMerkezi.get(ist.wcId) : undefined;
  const fason = fasonMu(a);
  // 4298: dış kontrol adımı da atölye dışındadır: istasyon, makine, süre ve paralel bölme alanları çıkmaz.
  const disarida = fason || disKontrolMu(a);
  const birim = sahip.unit ?? '';
  const k = adetBirimiMi(birim) ? cevrimdeParca(a) : 1;
  const yaz = (f: (x: Adim) => Adim, metin: string) => { dz.degistir(s.urunId, (l) => adimGuncelle(l, a.id, f), metin); };
  const eksik = rotaEksikleri(liste, dz.malzemeVar, dz.opAdi).find((x) => x.adimId === a.id);
  const istasyonlar = [...h.istasyon.values()].filter((x) => x.aktif || x.id === a.stationId);
  const makineler = h.makineler(a.stationId).filter((x) => x.status === 'aktif' || x.id === a.machineId);
  // 4248 R: kayıtlı yer artık kullanımda değilse seçicide kendi satırıyla kalır (sunucu var olan seçimi taslakta tutar).
  const yerler = (dz.durum.adimYerleri ?? []).map((y) => ({ deger: y.id, baslik: adimYeriBasligi(y) }));
  const yerSecenekleri = (secili: string | null | undefined) =>
    (secili == null || yerler.some((y) => y.deger === secili) ? yerler : [...yerler, { deger: secili, baslik: 'Kullanımda olmayan yer' }]);
  const istasyonYeri = `İstasyonun yeri${ist ? ` (${ist.code})` : ''}`;
  const onceki = tuketilenAdimlar(liste, idx);
  const onculler = adimOnculleri(liste)[idx] ?? null;
  const girisYeri = girisVarsayilani(onculler ?? (idx > 0 ? [liste[idx - 1]!] : []), istasyonYeri, (id) => h.istasyon.get(id)?.code);
  const birlesebilen = [...new Set([...birlesebilenDallar(liste, idx), ...adimBirlesen(a)])].sort();
  // 2542: kolun çatal ve birleşme yeri, kol çarpanı ve buradan açılan kollar (veri adım başına kalır).
  const dallar = dalBilgileri(liste);
  const kendiDali = dallar.find((b) => b.dal === adimDali(a)) ?? null;
  const buradanCatallanan = dallar.filter((b) => b.catal?.id === a.id);
  const yeniDal = serbestDal(liste);
  const birlesmemis = birlesebilenDallar(liste, idx).filter((d) => !adimBirlesen(a).includes(d));
  const kart = son ? null : akisKarti(sahip.id, liste, idx, dz.malzemeVar);
  const opSecenek = operasyonSecenekleri(h, a.opId);
  // Eksik uyarısının noktası eksiğin düzeltildiği sekmededir: giren Malzeme'de, dal Akış'ta, ayar süresi Operasyon'da.
  const eksikSekmede = (k: 'op' | 'mz' | 'ak'): string | null => {
    if (!eksik) return null;
    const m = eksik.metin;
    const yer = /giren/.test(m) ? 'mz' : /ayar süresi/.test(m) ? 'op' : 'ak';
    return yer === k ? m : null;
  };
  const adimAdi = (x: Adim) => { const o = h.op.get(x.opId); return `${o?.abbr ?? o?.code ?? 'OP'} ${String(x.seq)}`; };
  const girenEkle = (m: Malzeme, n: number) => {
    const varOlan = girenTekrari(a, m.id);
    if (varOlan !== null) {
      bildir('hata', girenTekrarIletisi(m.code));
      r.sec({ tur: 'giren', urunId: s.urunId, adimId: a.id, sira: varOlan, nid: '', miktar: s.miktar * (a.ins[varOlan]?.qty ?? 0) });
      return;
    }
    yaz((x) => ({ ...x, ins: [...x.ins, { itemId: m.id, qty: n, scrap: 0 }] }), `${m.code} giren eklendi`);
  };
  const yanEkle = (m: Malzeme, n: number) => { yaz((x) => ({ ...x, outs: [...x.outs, { itemId: m.id, qty: n, kind: 'yan' as const }] }), `${m.code} yan ürün eklendi`); };
  const hb = hazirlikBolumu(a);
  const ciktiKarti = !son && a.ciktiId != null ? h.malzeme.get(a.ciktiId) : undefined;
  const ciktiyaGit = () => {
    sekme.sec('mz');
    requestAnimationFrame(() => {
      const g = document.getElementById(`tc-rr1-cikti-${a.id}`) ?? document.querySelector<HTMLElement>('.tc-rr1-ciktibox button');
      g?.focus();
      g?.scrollIntoView({ block: 'center' });
    });
  };
  const sureParcalari = [
    ...(hb.hazirlik ? [`hazırlık ${sayi(hb.hazirlik)} dk`] : []),
    ...(hb.ayarli ? [`ayar ${hb.ayarDk === null ? YOK : sayi(hb.ayarDk)} dk`] : []),
    ...(a.proc !== null ? [`işlem ${sayi(a.proc)} dk/${birim || 'adet'}`] : []),
    ...(k > 1 ? [`çevrimde ${String(k)} parça`] : []),
  ];
  const fasonFirma = fason && a.fasonId ? (dz.durum.fasonFirms ?? []).find((f) => f.id === a.fasonId) : undefined;
  const yer = fason ? `Fason${fasonFirma ? ` · ${fasonFirma.code ?? fasonFirma.name}` : ' · firma seçilmedi'}${a.terminGun ? ` · termin ${String(a.terminGun)} gün` : ''}`
    : disarida ? `Dış kontrol${a.terminGun ? ` · bekleme ${String(a.terminGun)} gün` : ''}`
      : `İç üretim · ${ist ? ist.code : 'istasyon seçilmedi'}`;
  const ozetOp = [op?.name ?? 'Operasyon seçilmedi', yer, ...(disarida ? [] : sureParcalari)].join(' · ');
  const kunye: readonly (readonly [string, string])[] = [
    ['Operasyon', op?.name ?? 'seçilmedi'],
    ...(fason ? [['Yer', 'Fason'], ['Firma', fasonFirma ? fasonFirma.code ?? fasonFirma.name : 'seçilmedi'], ...(a.terminGun ? [['Termin', `${String(a.terminGun)} gün`] as const] : [])] as const
      : disarida ? [['Yer', 'Dış kontrol'], ...(a.terminGun ? [['Bekleme', `${String(a.terminGun)} gün`] as const] : [])] as const
        : [['Yer', 'İç üretim'], ['İstasyon', ist ? ist.code : 'seçilmedi']] as const),
    ...(disarida ? [] : [
      ...(hb.hazirlik ? [['Hazırlık', `${sayi(hb.hazirlik)} dk`] as const] : []),
      ...(hb.ayarli ? [['Ayar', `${hb.ayarDk === null ? YOK : sayi(hb.ayarDk)} dk`] as const] : []),
      ...(a.proc !== null ? [['İşlem', `${sayi(a.proc)} dk/${birim || 'adet'}`] as const] : []),
      ...(k > 1 ? [['Çevrimde', `${String(k)} parça`] as const] : []),
    ]),
  ];
  const ozetMz = [`${String(a.ins.length)} giren`, ...(son ? [] : [`çıktı ${ciktiKarti?.code ?? 'statülü'}`]),
    a.outs.length ? `${String(a.outs.length)} yan ürün` : 'yan ürün yok'].join(' · ');
  const ozetAk = [idx === 0 ? 'İlk adım' : onculler?.length === 0 ? 'Dalın ilk adımı' : `${BAG_ADI[a.dep]}${a.dep === 'ortulu' ? ` (${sayi(a.depQty ?? 1)} ${birim})` : ''}`,
    adimDali(a) ? `Dal ${adimDali(a) ?? ''}` : 'ana hat', ...(adimBirlesen(a).length ? [`birleşen: ${adimBirlesen(a).map((d) => `Dal ${d}`).join(', ')}`] : [])].join(' · ');
  const ozetAy = [`Fire %${sayi(a.rejectPct)}`, ...(disarida ? [] : [
    a.split === 'bol' ? 'paralel böl' : dz.insanli(a.stationId) ? 'tek kişi' : 'tek makine',
    a.alts.length ? `${String(a.alts.length)} alternatif` : 'alternatif yok',
    ilkParcaOzeti(ilkParca),
  ])].join(' · ');
  const sartSay = sartnameler.data ? (sartnameler.data.adimlar.find((x) => x.opNo === a.opNo)?.sartnameler.length ?? 0) : null;
  const talimatSurum = talimat.data?.surumler[0]?.surum ?? null;
  const ozetBg = [`Şartname ${sartSay === null ? YOK : String(sartSay)}`, `aparat ${ekipmanSay === null ? YOK : String(ekipmanSay)}`,
    talimatSurum === null ? 'talimat yok' : `talimat sürüm ${String(talimatSurum)}`].join(' · ');
  const kartlar = h.malzeme;
  const girdiMetni = idx === 0
    ? (a.ins.length ? a.ins.map((x) => kartlar.get(x.itemId)?.code ?? '?').join(', ') : 'Girenler')
    : a.dep === 'bagimsiz' ? 'Önceki adımı beklemez'
      : onceki.map((p) => { const k = akisKarti(sahip.id, liste, liste.indexOf(p), dz.malzemeVar); return kartBasligi(kartlar.get(k.itemId), k.adim, dz.opAdi); }).join(', ') || 'Girenler';
  const ciktiMetni = son || !kart ? `${sahip.code} (ürün)` : kartBasligi(kartlar.get(kart.itemId), kart.adim, dz.opAdi);
  return (
    <>
      <Baslik baslik={`${operasyonKodu(liste, a, op) ?? 'Adım'}\u00a0·\u00a0OP\u00a0${String(a.seq)}${a.opNo === null ? ' · yeni adım' : ''}`} etiket={sahipEtiketi(sahip)} kapat={kapat}
        ek={(
          // 3844 a: hatta dönmeden adımlar arasında gezinme; düğme gideceği adımı yazar. Sıra değiştiren düğmeler alt çubuktadır.
          <span className="tc-rr1-gezin" role="group" aria-label="Adımlar arasında git">
            {([[liste[idx - 1], 'up', 'Önceki'], [liste[idx + 1], 'down', 'Sonraki']] as const).map(([x, simge, ad]) => (
              <Dugme key={ad} tur="ikincil" className="tc-rr1-kd" simge={simge} disabled={!x} aria-label={x ? `${ad} adım: ${adimAdi(x)}` : `${ad} adım yok`}
                title={x ? `${ad} adım: ${adimAdi(x)}` : undefined}
                onClick={() => { if (x) r.sec({ tur: 'adim', urunId: s.urunId, adimId: x.id, seq: x.seq, miktar: s.miktar }); }}>
                <span className="tc-rr1-gezin-ad">{x ? adimAdi(x) : ad}</span>
              </Dugme>
            ))}
          </span>
        )} />
      {a.opNo === null && <YeniNumara no={a.seq} />}
      <div className="tc-rr1-adimoz">
        {/* 4353: künye etiketli; neyin ne olduğu okunur (eski tek satır "Torna · İç üretim · ORN-TORNA-1 · ayar 30 dk"). */}
        <dl className="tc-rr1-kunye" aria-label="Adım künyesi">
          {kunye.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>)}
        </dl>
        <div className="tc-rr1-adimoz-akis">
          <span className="tc-rr1-adimoz-k"><small>Girdi</small><b title={girdiMetni}>{girdiMetni}</b></span>
          <Simge ad="chev-right" boyut="k" />
          {son ? (
            <span className="tc-rr1-adimoz-k"><small>Çıktı · son adım, ürün stoğa girer</small><b title={ciktiMetni}>{ciktiMetni}</b></span>
          ) : (
            <button type="button" className={`tc-rr1-adimoz-k tc-rr1-adimoz-cikti${ciktiKarti ? ' tc-rr1-adimoz-kart' : ''}`} onClick={ciktiyaGit}
              aria-label={`Adımın çıktısı: ${ciktiMetni}. ${duzen ? 'Değiştirmek için' : 'Görmek için'} Malzeme bölümündeki çıktı alanına git`}>
              <small>{ciktiKarti ? `Çıktı · ${(TUR_ADI[ciktiKarti.type] ?? '').toLocaleLowerCase('tr-TR')}` : 'Çıktı · statülü ara hâl'}{duzen ? (ciktiKarti ? ' · değiştir' : ' · kart seç') : ''}</small>
              <b title={ciktiMetni}>{ciktiKarti ? <><span className={`tc-rr1-slot tc-rr1-slot-${ciktiKarti.type}`}>{turKisa(ciktiKarti.type)}</span>{' '}</> : null}{ciktiMetni}</b>
            </button>
          )}
        </div>
      </div>
      {!duzen && r.yetki.rotaYaz && <p className="tc-rr1-ipucu">Bu revizyon salt gösteriliyor; değiştirmek için açık taslağı seç.</p>}
      {eksik && <div className="tc-rr1-warnbox" role="alert">{eksik.metin}. Eksik rota onaya gönderilemez ve emri plana alınmaz.</div>}
      <AdimSekmeleri secili={sekme.sekme} sec={sekme.sec} sekmeler={[
        { k: 'op', baslik: fason ? 'Operasyon ve firma' : 'Operasyon ve yer', kisa: 'Operasyon', simge: 'gear', ozet: ozetOp, uyari: eksikSekmede('op'), icerik: (<>
        <div className="tc-rr1-ikili">
          <div className="tc-rr1-ikili-k">
            <AramaliSecimAlani etiket="Operasyon" deger={a.opId} secenekler={opSecenek} kapali={!duzen} bos={op ? undefined : 'Operasyon seç…'}
              yaz={(v) => { yaz((x) => operasyonYaz(x, h.op.get(v)), 'Operasyon değişti'); }} />
          </div>
          <div className="tc-rr1-ikili-k"><UretimYeri r={r} s={s} a={a} duzen={duzen} /></div>
        </div>
        {!disarida && (
          <>
            <div className="tc-rr1-ikili">
            <div className="tc-rr1-ikili-k">
            <SecimAlani etiket="İstasyon" deger={a.stationId ?? ''} kapali={!duzen} bos="Seç…"
              secenekler={istasyonlar.map((x) => ({ deger: x.id, baslik: `${x.code} ${x.name}` }))}
              yaz={(v) => { yaz((x) => istasyonYaz(x, v || null), 'İstasyon değişti'); }} />
            {/* Operasyon seçilince istasyon gelir; varsayılan istasyon sonradan tanımlanınca eski adım boş kalır, aynı operasyonu yeniden seçmek de bir şey değiştirmez. */}
            {duzen && !a.stationId && op?.stationId && h.istasyon.get(op.stationId)?.aktif === true && (
              <p className="tc-rr1-ipucu tc-rr1-satirnot">
                {`${op.abbr ?? op.code} operasyonunun varsayılan istasyonu ${[h.istasyon.get(op.stationId)?.code, h.istasyon.get(op.stationId)?.name].filter(Boolean).join(' ')}.`}{' '}
                <button type="button" className="tc-rr1-linkbtn" onClick={() => { yaz((x) => istasyonYaz(x, op.stationId), 'Varsayılan istasyon atandı'); }}>Bu istasyonu ata</button>
              </p>
            )}
            {ist && (
              <p className="tc-rr1-ipucu tc-rr1-satirnot">
                {[im ? `${im.code} ${im.name}` : null, `verim %${sayi(ist.eff)}`, `paralel ${sayi(ist.count)}`].filter(Boolean).join(' · ')}{' '}
                <button type="button" className="tc-rr1-linkbtn" onClick={() => { r.git('res'); }}>Kaynaklar&apos;da aç</button>
              </p>
            )}
            </div>
            {dz.insanli(a.stationId) ? (
              // 2685: insanlı istasyonda adayları istasyonda yetkin kişilerdir; makineleri olsa da aday olmaz (kapasite-insan.md madde 2).
              <div className="tc-rr1-alan">
                {/* 2698 c: insanlı istasyonda kaynak istasyondur (yetkin kişiler), makine değil. */}
                <span className="tc-rr1-lbl">İstasyon</span>
                <small className="tc-rr1-ipucu">
                  İnsanlı istasyon: iş, istasyonda yetkin ve vardiyası olan kişilere açılır; makine seçilmez.
                  {a.machineId && ' Bu adımda eskiden seçilmiş bir makine var; plan onu kullanmaz.'}
                </small>
                {a.machineId && duzen && (
                  <Dugme simge="x" onClick={() => { yaz((x) => ({ ...x, machineId: null }), 'Makine seçimi kaldırıldı'); }}>Makine seçimini kaldır</Dugme>
                )}
              </div>
            ) : (
              <div className="tc-rr1-alan">
                <SecimAlani etiket="Makine" deger={a.machineId ?? ''} kapali={!duzen || makineler.length === 0} bos="Planlayıcı seçer"
                  secenekler={makineler.map((x) => ({ deger: x.id, baslik: `${x.code} ${x.name}` }))}
                  yaz={(v) => { yaz((x) => ({ ...x, machineId: v || null }), 'Makine değişti'); }} />
                <small className="tc-rr1-ipucu">
                  {makineler.length ? 'Boş bırakılırsa makineyi planlayıcı seçer; seçilirse plan adımı bu makineye sabitler.' : 'Bu istasyonda tanımlı aktif makine yok.'}
                  {a.machineId && a.alts.length > 0 ? ' Makine seçili: alternatif istasyonlar bu adımda kullanılmaz.' : ''}
                </small>
              </div>
            )}
            </div>
            <span className="tc-rr1-lbl">Süreler</span>
            {/* Hazırlık bölümü (1310 a): toplam hazırlık = hazırlık + ayar; ayar süresi yalnız "Ayarcı gerekir" işaretliyken girilir.
                4366: her süre dakika saklanır, birim yalnız gösterimdir. */}
            <div className="tc-rr1-sure4">
              <SureAlani etiket="Hazırlık / parti" dk={hb.hazirlik} kapali={!duzen} yaz={(v) => { yaz((x) => hazirlikYaz(x, { hazirlik: v }), 'Hazırlık süresi değişti'); }} />
              <SureAlani etiket="Ayar / parti" dk={hb.ayarli ? hb.ayarDk : null} kapali={!duzen || !hb.ayarli} yerTutucu={hb.ayarli ? undefined : 'yok'}
                yaz={(v) => { yaz((x) => hazirlikYaz(x, { ayarDk: v }), 'Ayar süresi değişti'); }} />
              <SureAlani etiket={`İşlem / ${birim || 'adet'}`} dk={a.proc} kapali={!duzen} yaz={(v) => { yaz((x) => sureYaz(x, 'proc', v), 'İşlem süresi değişti'); }} />
              <SureAlani etiket={`Değişim / ${birim || 'adet'}`} dk={a.chg} kapali={!duzen} yerTutucu="boş" yaz={(v) => { yaz((x) => sureYaz(x, 'chg', v), 'Değişim süresi değişti'); }} />
            {adetBirimiMi(birim) && (
              // Çevrimde parça (3814 a): tezgâh bir çevrimde k parça işler. 4366: plan çevrim başına sayar (30 adet, 100'lük çevrim: bir çevrim).
              // 4353: süre alanlarıyla aynı ızgarada durur; ayrı satıra düşüp tek başına kalmaz.
              <>
                <SayiAlani etiket="Çevrimde parça" deger={k} kapali={!duzen} tamSayi enCok={CEVRIMDE_PARCA_EN_COK} yerTutucu="1"
                  yaz={(v) => { yaz((x) => cevrimdeParcaYaz(x, v), 'Çevrimde parça değişti'); kDegistiYaz(true); }} />
                {k > 1 && (
                  <SureAlani etiket="Makine çevrimi" dk={makineCevrimi(a)} kapali={!duzen}
                    yaz={(v) => { yaz((x) => makineCevrimiYaz(x, v), 'Makine çevrimi değişti'); kDegistiYaz(false); }} />
                )}
              </>
            )}
            </div>
            {aqlKurali && op?.group === 'KAL' && (
              // 4367 D4: süre Kalite Merkezi'nin AQL numunesiyle sayılır; rota yalnız söyler, alanlar değişmez.
              <small className="tc-rr1-ipucu" data-aql-bilgi>Numune başına sayılır (Kalite Merkezi AQL): planda işlem süresi lotun numune adedi kadardır, emrin hedef süresi tüm adettir.</small>
            )}
            <div className="tc-rr1-sure4">
              <SureAlani etiket="Bekleme (adımdan sonra)" dk={a.beklemeDk ?? null} kapali={!duzen} birimler={['dk', 'sa', 'gun']} yerTutucu="yok"
                yaz={(v) => { yaz((x) => beklemeYaz(x, v), 'Bekleme süresi değişti'); }} />
            </div>
            <small className="tc-rr1-ipucu">Adım bitince sonraki adım bu kadar bekler (kuruma, yaşlandırma). Tezgâh boşalır; süre gece ve tatilde de akar, adetten bağımsızdır.</small>
            <p className="tc-rr1-ipucu" role="status">
              {kDegisti && k > 1 ? `İşlem / adet ${a.proc === null ? YOK : `${sayi(a.proc)} dk`} korundu; bir çevrimdeki parça sayısı değiştiyse makine çevrimini yeniden yazın.` : ''}
            </p>
            <IsaretKutusu etiket="Ayarcı gerekir (ayar süresi ayarcıyla planlanır)" checked={hb.ayarli} disabled={!duzen}
              onChange={(e) => { const v = e.target.checked; yaz((x) => hazirlikYaz(x, { ayarli: v }), v ? 'Ayar eklendi' : 'Ayar kaldırıldı'); }} />
            <p className="tc-rr1-ipucu tc-rr1-satirnot">
              {`Toplam hazırlık ${a.setup === null ? YOK : `${sayi(a.setup)} dk`} · parça başı süre ${sayi(cevrimToplami(a.proc, a.chg))} dk`}
              {k > 1 && makineCevrimi(a) !== null ? ` · makine çevrimi ${sayi(makineCevrimi(a) ?? 0)} dk, ${String(k)} parça; plan çevrim başına sayar` : ''}
              {a.beklemeDk ? ` · sonra ${birimliSure(a.beklemeDk)} bekleme (tezgâh boş)` : ''}
              {(() => { const o = degisimOrani(a.proc, a.chg); return o === null ? '' : ` · değişim %${sayi(Math.round(o * 10) / 10)}`; })()}{' '}
              <button type="button" className="tc-rr1-linkbtn" onClick={() => { r.git('sureler'); }}>Süreler bölümü</button>
              {duzen && op && katalogdanFarkli(a, op) && (
                <>{' '}<button type="button" className="tc-rr1-linkbtn" onClick={() => { yaz((x) => katalogaDon(x, op), 'Katalog değerlerine dönüldü'); }}>Katalog değerlerine dön ({op.abbr ?? op.code})</button></>
              )}
            </p>
            {/* 4523: giriş ve çıkış yeri çoğu adımda istasyonun yeridir; süreleri aşağı itmesin diye katlanır, seçili yer varsa açık gelir. */}
            <details key={`yer${a.id}`} className="tc-rr1-yer-ayrinti" open={Boolean(a.girisYeriId ?? a.cikisYeriId)}>
              <summary>Giriş ve çıkış yeri <small className="tc-rr1-ipucu">{a.girisYeriId ?? a.cikisYeriId ? 'adıma özel yer seçili' : istasyonYeri}</small></summary>
            <div className="tc-rr1-alan">
              <SecimAlani etiket="Giriş yeri" deger={a.girisYeriId ?? ''} kapali={!duzen} bos={girisYeri}
                secenekler={yerSecenekleri(a.girisYeriId)} yaz={(v) => { yaz((x) => adimYeriYaz(x, 'girisYeriId', v || null), 'Giriş yeri değişti'); }} />
              <SecimAlani etiket="Çıkış yeri" deger={a.cikisYeriId ?? ''} kapali={!duzen} bos={istasyonYeri}
                secenekler={yerSecenekleri(a.cikisYeriId)} yaz={(v) => { yaz((x) => adimYeriYaz(x, 'cikisYeriId', v || null), 'Çıkış yeri değişti'); }} />
              <small className="tc-rr1-ipucu">Varsayılan: üretim akışında Nereden ve Nereye bu yerle dolar. Boşsa giriş önceki adımın istasyonu, çıkış bu adımın istasyonudur.</small>
            </div>
            </details>
          </>
        )}
        </>) },
        { k: 'mz', baslik: 'Malzeme', kisa: 'Malzeme', simge: 'box', ozet: ozetMz, sayi: a.ins.length, uyari: eksikSekmede('mz'), icerik: (<>
        <Bolme baslik={`Girenler (${String(a.ins.length)})`}>
          {a.ins.length > 0 ? (
            <div className={`tc-rr1-qt tc-rr1-girenler${duzen ? '' : ' tc-rr1-girenler-salt'}`}>
              <div className="tc-rr1-qtr tc-rr1-qtbas" aria-hidden="true">
                <span>Malzeme</span><span>Miktar / 1 {birim || 'adet'}</span><span>Fire %</span>{duzen && <span />}
              </div>
              {a.ins.map((x, sira) => {
                const gm = h.malzeme.get(x.itemId);
                return (
                  <div key={`${x.itemId}-${String(sira)}`} className="tc-rr1-qtr">
                    <button type="button" className="tc-rr1-qtn" onClick={() => { r.sec({ tur: 'giren', urunId: s.urunId, adimId: a.id, sira, nid: '', miktar: s.miktar * x.qty }); }}>
                      <span className={`tc-rr1-slot tc-rr1-slot-${gm?.type ?? 'yok'}`}>{gm ? turKisa(gm.type) : '?'}</span>{' '}
                      <b>{gm?.code ?? 'Silinmiş kart'}</b> <small>{gm?.name ?? ''}</small>
                    </button>
                    <SayiAlani etiket={`${gm?.code ?? ''} miktarı`} deger={x.qty} birim={gm?.unit ?? ''} kapali={!duzen}
                      yaz={(v) => { yaz((y) => ({ ...y, ins: y.ins.map((g, i) => (i === sira ? { ...g, qty: v ?? 0 } : g)) }), 'Giren miktarı değişti'); }} />
                    <SayiAlani etiket={`${gm?.code ?? ''} fire yüzdesi`} deger={x.scrap} birim="% fire" kapali={!duzen}
                      yaz={(v) => { yaz((y) => ({ ...y, ins: y.ins.map((g, i) => (i === sira ? { ...g, scrap: v ?? 0 } : g)) }), 'Giren firesi değişti'); }} />
                    {duzen && (
                      <button type="button" className="tc-rr1-ib" aria-label={`${gm?.code ?? ''} girenini kaldır`}
                        onClick={() => { yaz((y) => ({ ...y, ins: y.ins.filter((_, i) => i !== sira) }), 'Giren kaldırıldı'); }}>
                        <Simge ad="x" boyut="k" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : <p className="tc-rr1-ipucu">Bu adıma ek malzeme girmiyor; önceki adımın çıktısıyla devam eder.</p>}
          {duzen && idx === 0 && <HamOnerisi urunId={s.urunId} adimlar={liste} malzeme={h.malzeme} ekle={girenEkle} />}
          {duzen && <HizliEkle liste={[...h.malzeme.values()]} girdi haricId={sahip.id} ekle={girenEkle} etiket="Giren malzeme" />}
        </Bolme>
        {!son && (
          <AdimCiktisi liste={[...h.malzeme.values()]} sahip={sahip} adimlar={liste} a={a} duzen={duzen} yaz={yaz}
            statuluBaslik={kartBasligi(h.malzeme.get(tasinanMalzeme(sahip.id, liste, idx, dz.malzemeVar)), a, dz.opAdi)}
            opAdi={dz.opAdi(a.opId)}
            rotali={(id) => (dz.durum.routeRevs ?? []).some((x) => x.itemId === id)} />
        )}
        <Bolme baslik={`Yan ürünler (${String(a.outs.length)})`}>
          {a.outs.length > 0 ? (
            <div className="tc-rr1-qt">
              {a.outs.map((x, sira) => {
                const ym = h.malzeme.get(x.itemId);
                return (
                  <div key={`${x.itemId}-${String(sira)}`} className="tc-rr1-qtr">
                    <button type="button" className="tc-rr1-qtn" onClick={() => { r.sec({ tur: 'yan', urunId: s.urunId, adimId: a.id, sira, nid: '', miktar: s.miktar * x.qty }); }}>
                      <span className={`tc-rr1-slot tc-rr1-slot-${ym?.type ?? 'yok'}`}>{ym ? turKisa(ym.type) : '?'}</span>{' '}
                      <b>{ym?.code ?? 'Silinmiş kart'}</b> <small>{ym?.name ?? ''}</small>
                    </button>
                    <SayiAlani etiket={`${ym?.code ?? ''} yan ürün miktarı`} deger={x.qty} birim={ym?.unit ?? ''} kapali={!duzen}
                      yaz={(v) => { yaz((y) => ({ ...y, outs: y.outs.map((g, i) => (i === sira ? { ...g, qty: v ?? 0 } : g)) }), 'Yan ürün miktarı değişti'); }} />
                    {duzen && (
                      <button type="button" className="tc-rr1-ib" aria-label={`${ym?.code ?? ''} yan ürününü kaldır`}
                        onClick={() => { yaz((y) => ({ ...y, outs: y.outs.filter((_, i) => i !== sira) }), 'Yan ürün kaldırıldı'); }}>
                        <Simge ad="x" boyut="k" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : <p className="tc-rr1-ipucu">Yan ürün: bu adımdan ana ürünle birlikte çıkan, başka yerde kullanılan ya da satılan ürün. Çoğu adımda yoktur.</p>}
          {duzen && <HizliEkle liste={[...h.malzeme.values()]} girdi={false} haricId={null} ekle={yanEkle} etiket="Yan ürün" />}
        </Bolme>
        <p className="tc-rr1-ipucu">Miktarlar 1 {birim} {sahip.type === 'mamul' ? 'ürün' : sahip.code} başınadır.</p>
        </>) },
        { k: 'ak', baslik: 'Akış ve dal', kisa: 'Akış', simge: 'route', ozet: ozetAk, uyari: eksikSekmede('ak'), icerik: (<>
        <Bolme baslik={idx === 0 || onculler?.length === 0 ? 'Önceki adımla ilişki'
          : onculler ? `Beklediği adımlarla ilişki (${onculler.map((o) => `OP ${String(o.seq)}`).join(', ')} → OP ${String(a.seq)})`
            : `Önceki adımla ilişki (OP ${String(liste[idx - 1]?.seq ?? '')} → OP ${String(a.seq)})`} ek="tc-rr1-depbox">
          {idx === 0 ? <p className="tc-rr1-ipucu">Bu rotanın ilk adımı; emir başlayınca ve girenleri hazır olunca başlar.</p>
            : onculler?.length === 0 ? <p className="tc-rr1-ipucu">Dalın ilk adımı; hiçbir adımı beklemez, girenleri hazır olunca başlar.</p> : (
            <>
              <div className="tc-rr1-depsel">
                {BAGIMLILIK_SIRASI.map((k) => (
                  <button key={k} type="button" className={`tc-rr1-depb${a.dep === k ? ' tc-rr1-on' : ''}`} aria-pressed={a.dep === k} disabled={!duzen}
                    onClick={() => { yaz((x) => bagimlilikYaz(x, k), 'Bağlılık değişti'); }}>
                    <b>{BAG_ADI[k]}</b><small>{BAG_ACIKLAMA[k]}</small>
                  </button>
                ))}
              </div>
              {a.dep === 'ortulu' && (
                <SayiAlani etiket={`Kaç ${birim} çıkınca başlasın`} deger={a.depQty ?? 1} kapali={!duzen} ipucu="Bu adım öncekinden önce bitemez."
                  yaz={(v) => { yaz((x) => ({ ...x, depQty: v !== null && v > 0 ? v : 1 }), 'Örtüşme değişti'); }} />
              )}
            </>
          )}
        </Bolme>
        <Bolme baslik="Dal" ek="tc-rr1-dalbox">
          <SecimAlani etiket="Bu adımın dalı" deger={adimDali(a) ?? ''} kapali={!duzen} bos="Ana hat"
            secenekler={[...new Set([...DAL_HARFLERI, ...(adimDali(a) ? [adimDali(a) ?? ''] : [])])].map((d) => ({ deger: d, baslik: `Dal ${d}` }))}
            yaz={(v) => { yaz((x) => dalYaz(x, v || null), 'Dal değişti'); }} />
          {kendiDali && <p className="tc-rr1-ipucu" data-parca="dal-etiketi">{dalEtiketi(kendiDali)}</p>}
          {kendiDali && (
            <SayiAlani etiket={`Dal ${kendiDali.dal}: 1 mamul için adet`} deger={kendiDali.carpan ?? adimCarpani(a)} kapali={!duzen} birim="adet"
              ipucu={kendiDali.carpan === null ? 'Dalın adımlarında farklı adet var; yazılan değer dalın bütün adımlarına geçer.'
                : 'Bu dalda bir mamul için kaç parça işlenir; dalın bütün adımlarına yazılır, adım adedi emir adedi ile çarpılır.'}
              yaz={(v) => { dz.degistir(s.urunId, (l) => dalCarpaniYaz(l, kendiDali.dal, v), `Dal ${kendiDali.dal} çarpanı değişti`); }} />
          )}
          {buradanCatallanan.map((b) => <p key={b.dal} className="tc-rr1-ipucu" data-parca="dal-etiketi">{dalEtiketi(b)}</p>)}
          {birlesebilen.length > 0 ? (
            <div className="tc-rr1-dalsec" role="group" aria-label="Bu adımda birleşen dallar">
              <span>Bu adımda birleşen dallar</span>
              {birlesebilen.map((d) => (
                <IsaretKutusu key={d} etiket={`Dal ${d}`} checked={adimBirlesen(a).includes(d)} disabled={!duzen}
                  onChange={(e) => { yaz((x) => birlesenYaz(x, d, e.target.checked), e.target.checked ? `Dal ${d} birleşti` : `Dal ${d} birleşmesi kaldırıldı`); }} />
              ))}
            </div>
          ) : <p className="tc-rr1-ipucu">Dallar paralel yürür; birleşeceği adımda burada seçilir. Aynı daldaki önceki adım kendiliğinden beklenir.</p>}
          {duzen && (
            <p className="tc-rr1-satirnot tc-rr1-baglar">
              {adimDali(a) === null && !son && (
                <button type="button" className="tc-rr1-linkbtn" disabled={yeniDal === null} title={yeniDal === null ? 'Sekiz dalın hepsi kullanılıyor' : undefined}
                  onClick={() => { if (yeniDal) { r.sec({ tur: 'adimEkle', urunId: s.urunId, sonraId: a.id, dal: yeniDal }); r.paletAc(); } }}>
                  Buradan kol aç
                </button>
              )}
              {adimDali(a) === null && (
                <button type="button" className="tc-rr1-linkbtn" disabled={yeniDal === null} title={yeniDal === null ? 'Sekiz dalın hepsi kullanılıyor' : 'Rotanın başından başlayıp bu adımda ana hatta katılan bağımsız dal'}
                  onClick={() => { if (yeniDal) { r.sec({ tur: 'adimEkle', urunId: s.urunId, sonraId: liste[idx - 1]?.id ?? null, dal: yeniDal, katilir: a.id }); r.paletAc(); } }}>
                  Buraya katılan dal ekle
                </button>
              )}
              {birlesmemis.length > 0 && (
                <button type="button" className="tc-rr1-linkbtn" onClick={() => { dz.degistir(s.urunId, (l) => kollariBirlestir(l, a.id), `Dal ${birlesmemis.join(', ')} bu adımda birleşti`); }}>
                  Kolları burada birleştir ({birlesmemis.map((d) => `Dal ${d}`).join(', ')})
                </button>
              )}
            </p>
          )}
        </Bolme>
        </>) },
        { k: 'ay', baslik: 'Planlama', kisa: 'Planlama', simge: 'gauge', ozet: ozetAy, icerik: (<>
        <div className="tc-rr1-ig">
          <SayiAlani etiket="Fire / ret payı %" deger={a.rejectPct} kapali={!duzen}
            yaz={(v) => { yaz((x) => ({ ...x, rejectPct: Math.min(95, Math.max(0, v ?? 0)) }), 'Fire payı değişti'); }} />
          {!disarida && (
            <SecimAlani etiket={dz.insanli(a.stationId) ? 'Kişi kullanımı' : 'Makine kullanımı'} deger={a.split} kapali={!duzen}
              secenekler={[{ deger: 'tek', baslik: dz.insanli(a.stationId) ? 'Tek kişide' : 'Tek makinede' }, { deger: 'bol', baslik: 'Paralel böl' }]}
              yaz={(v) => { yaz((x) => ({ ...x, split: v === 'bol' ? 'bol' : 'tek' }), 'Makine kullanımı değişti'); }} />
          )}
          {!disarida && a.split === 'bol' && (
            <SayiAlani etiket="En küçük parça" deger={a.minLot} kapali={!duzen} yerTutucu="boş"
              yaz={(v) => { yaz((x) => ({ ...x, minLot: v !== null && v > 0 ? Math.round(v) : null }), 'En küçük parça değişti'); }} />
          )}
        </div>
        <p className="tc-rr1-ipucu">Fire yalnızca planı büyütür: bu adımda kaybedilecek pay kadar önceki adımlar ve girenler fazla planlanır. Hurda rotada tanımlanmaz.</p>
        {!disarida && (
          <>
            <div className="tc-rr1-altbox">
              <span className="tc-rr1-lbl">Alternatif istasyonlar</span>
              {a.alts.map((id) => {
                const x = h.istasyon.get(id);
                const t = a.altTimes[id];
                return (
                  <div key={id} className="tc-rr1-altrow">
                    <span className="tc-rr1-chip">{x ? `${x.code} ${x.name}` : `İstasyon #${id}`}</span>
                    <SayiAlani etiket={`${x?.name ?? id} çevrim toplamı (dk)`} enCok={SURE_EN_COK} deger={t && (t.cycle ?? 0) > 0 ? t.cycle : null} yerTutucu={sayi(a.cycle)} kapali={!duzen}
                      yaz={(v) => { yaz((y) => ({ ...y, altTimes: { ...y.altTimes, [id]: { setup: y.altTimes[id]?.setup ?? null, cycle: v } } }), 'Alternatif süresi değişti'); }} />
                    <SayiAlani etiket={`${x?.name ?? id} hazırlık (dk)`} enCok={SURE_EN_COK} deger={t?.setup ?? null} yerTutucu={sayi(a.setup)} kapali={!duzen}
                      yaz={(v) => { yaz((y) => ({ ...y, altTimes: { ...y.altTimes, [id]: { cycle: y.altTimes[id]?.cycle ?? null, setup: v } } }), 'Alternatif süresi değişti'); }} />
                    {duzen && (
                      <button type="button" className="tc-rr1-ib" aria-label={`${x?.name ?? id} alternatifini kaldır`}
                        onClick={() => {
                          yaz((y) => {
                            const { [id]: _silinen, ...kalan } = y.altTimes;
                            return { ...y, alts: y.alts.filter((z) => z !== id), altTimes: kalan };
                          }, 'Alternatif kaldırıldı');
                        }}>
                        <Simge ad="x" boyut="k" />
                      </button>
                    )}
                  </div>
                );
              })}
              {duzen && (
                <select className="tc-rr1-secim" value="" aria-label="Alternatif istasyon ekle"
                  onChange={(e) => { const v = e.target.value; if (v) yaz((y) => (y.alts.includes(v) ? y : { ...y, alts: [...y.alts, v] }), 'Alternatif eklendi'); }}>
                  <option value="">Alternatif ekle</option>
                  {istasyonlar.filter((x) => x.id !== a.stationId && !a.alts.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}
                </select>
              )}
              <p className="tc-rr1-ipucu">Alternatifte süreyi boş bırakırsan ana istasyonun süresi kullanılır. Süre ayrıca istasyonun verimiyle düzeltilir.</p>
            </div>
            <IsaretKutusu etiket="Yarıda kalıp dönülünce hazırlık yeniden eklensin" checked={a.resetup} disabled={!duzen}
              onChange={(e) => { const v = e.target.checked; yaz((x) => ({ ...x, resetup: v }), 'Yeniden hazırlık değişti'); }} />
            <IlkParcaSatiri malzemeNo={Number(s.urunId)} d={ilkParca} />
          </>
        )}
        </>) },
        { k: 'bg', baslik: 'Belgeler', kisa: 'Belgeler', simge: 'file', ozet: ozetBg, sayi: sartSay, icerik: (<>
        <AdimSartnameleri rev={dz.gorulen(s.urunId)} opNo={a.opNo} fason={fason} yazabilir={duzen} kayitBekliyor={dz.taslakVar(s.urunId) || dz.mesgul}
          taslakAc={() => { const g = dz.gorulen(s.urunId); if (g) void dz.yeniTaslak(s.urunId, g); }} />
        <AdimEkipmani rev={dz.gorulen(s.urunId)} opNo={a.opNo} yazabilir={duzen} kayitBekliyor={dz.taslakVar(s.urunId) || dz.mesgul} />
        <AdimTalimati urunId={Number(s.urunId)} opNo={a.opNo} revizyonId={gorulen ? Number(gorulen.id) : null} tipId={Number(a.opId) || null} fason={fason} />
        </>) },
      ]} />
      {duzen && (
        <div className="tc-rr1-altcubuk">
          <span className="tc-rr1-altcubuk-ad">Sırada taşı</span>
          {/* 3248-2: yatay hatta taşıma yalnız kendi şeridindedir (ana hat ya da aynı dal); dalın hattaki yeri kalır. */}
          {r.hatli ? ([[-1, 'chev-left', 'Öne taşı'], [1, 'chev-right', 'Geriye taşı']] as const).map(([yon, simge, ad]) => (
            <Dugme key={ad} tur="ikincil" simge={simge} disabled={seritKomsusu(liste, a.id, yon) === null}
              onClick={() => { dz.tasi(s.urunId, (l) => seritteKaydir(l, a.id, yon), `Adım ${ad === 'Öne taşı' ? 'öne' : 'geriye'} taşındı`); }}>
              {ad}
            </Dugme>
          )) : (
            <>
              <Dugme tur="ikincil" simge="up" disabled={idx === 0} onClick={() => { const p = liste[idx - 1]; if (p) dz.tasi(s.urunId, (l) => adimSurukle(l, a.id, p.id), 'Adım yukarı taşındı'); }}>Yukarı taşı</Dugme>
              <Dugme tur="ikincil" simge="down" disabled={son} onClick={() => { const n = liste[idx + 1]; if (n) dz.tasi(s.urunId, (l) => adimSurukle(l, a.id, n.id), 'Adım aşağı taşındı'); }}>Aşağı taşı</Dugme>
            </>
          )}
          <Dugme tur="ikincil" simge="plus" onClick={() => { r.paletAc(); }}>Sonrasına adım</Dugme>
          <span className="tc-rr1-altcubuk-bosluk" />
          <Dugme tur="tehlike" simge="trash" onClick={() => { if (dz.degistir(s.urunId, (l) => adimSil(l, a.id), `OP ${String(statuNo(a))} silindi`)) r.sec(null); }}>Adımı sil</Dugme>
        </div>
      )}
    </>
  );
}

function KalemPaneli({ r, s, kapat }: { r: RotaEkrani; s: Extract<Secim, { tur: 'giren' | 'yan' }>; kapat: () => void }) {
  const { duzen: dz } = r;
  const { h } = dz;
  const a = dz.adimlar(s.urunId).find((x) => x.id === s.adimId);
  const sahip = h.malzeme.get(s.urunId);
  const giren = s.tur === 'giren';
  const kalem = a ? (giren ? a.ins[s.sira] : a.outs[s.sira]) : undefined;
  if (!a || !sahip || !kalem) return <BosPanel r={r} />;
  const m = h.malzeme.get(kalem.itemId);
  const duzen = dz.duzenlenebilir(s.urunId);
  const op = h.op.get(a.opId);
  const yaz = (f: (x: Adim) => Adim, metin: string) => { dz.degistir(s.urunId, (l) => adimGuncelle(l, a.id, f), metin); };
  const rotali = m ? dz.adimlar(m.id).length > 0 : false;
  return (
    <>
      <Baslik baslik={`${giren ? 'Giren' : 'Yan ürün'}: ${m?.code ?? '?'}`} etiket={sahipEtiketi(sahip, `${op?.abbr ?? ''} ${String(a.seq)}`)} kapat={kapat} />
      <Bolme baslik={giren ? 'Bu adımdaki kullanım' : 'Bu adımdan çıkış'}>
        <div className="tc-rr1-ig">
          <div className="tc-rr1-alan tc-rr1-genis"><span>Malzeme</span><b>{m ? `${m.code} ${m.name}` : 'Silinmiş kart'}</b></div>
          <SayiAlani etiket={`Miktar (1 ${sahip.unit ?? ''} başına)`} deger={kalem.qty} kapali={!duzen}
            yaz={(v) => {
              yaz((x) => (giren ? { ...x, ins: x.ins.map((g, i) => (i === s.sira ? { ...g, qty: v ?? 0 } : g)) }
                : { ...x, outs: x.outs.map((g, i) => (i === s.sira ? { ...g, qty: v ?? 0 } : g)) }), 'Miktar değişti');
            }} />
          {giren && 'scrap' in kalem && (
            <SayiAlani etiket="Fire %" deger={kalem.scrap} kapali={!duzen}
              yaz={(v) => { yaz((x) => ({ ...x, ins: x.ins.map((g, i) => (i === s.sira ? { ...g, scrap: v ?? 0 } : g)) }), 'Fire değişti'); }} />
          )}
        </div>
        {!giren && <p className="tc-rr1-ipucu">Yan ürün, ana ürünle birlikte bu adımdan çıkar ve emir tamamlanınca stoğa girer. Birim maliyeti varsa değeri ürün maliyetinden düşülür.</p>}
        {duzen && (
          <div className="tc-rr1-btnrow">
            <Dugme tur="ikincil" onClick={() => { r.sec({ tur: giren ? 'girenEkle' : 'yanEkle', urunId: s.urunId, adimId: a.id, yerine: s.sira }); }}>Listeden değiştir</Dugme>
          </div>
        )}
      </Bolme>
      {m && (
        <Bolme baslik={`Malzeme kartı: ${m.code}`}>
          <KartBilgisi r={r} m={m} />
          {giren && m.type !== 'ham' && (
            <div className="tc-rr1-btnrow">
              {rotali ? (
                <>
                  {s.nid !== '' && <Dugme tur="ikincil" onClick={() => { r.kapaliDegistir(s.nid); }}>{r.kapali.has(s.nid) ? 'Alt akışı göster' : 'Alt akışı gizle'}</Dugme>}
                  <Dugme tur="ikincil" onClick={() => { r.kokSec(m.id); }}>Ayrı şemada aç</Dugme>
                </>
              ) : dz.duzenlenebilir(m.id) && (
                <Dugme tur="birincil" onClick={() => { r.sec({ tur: 'adimEkle', urunId: m.id, sonraId: null }); r.paletAc(); }}>Bu yarı mamule rota oluştur</Dugme>
              )}
            </div>
          )}
        </Bolme>
      )}
      <div className="tc-rr1-isec tc-rr1-btnrow">
        {duzen && (
          <Dugme tur="tehlike" onClick={() => {
            yaz((x) => (giren ? { ...x, ins: x.ins.filter((_, i) => i !== s.sira) } : { ...x, outs: x.outs.filter((_, i) => i !== s.sira) }), giren ? 'Giren kaldırıldı' : 'Yan ürün kaldırıldı');
            r.sec({ tur: 'adim', urunId: s.urunId, adimId: a.id, seq: a.seq, miktar: s.miktar });
          }}>Adımdan çıkar</Dugme>
        )}
        <Dugme tur="ikincil" onClick={() => { r.sec({ tur: 'adim', urunId: s.urunId, adimId: a.id, seq: a.seq, miktar: s.miktar }); }}>Adıma dön</Dugme>
      </div>
    </>
  );
}

function SecmeliPanel({ r, s, kapat }: { r: RotaEkrani; s: Extract<Secim, { tur: 'girenEkle' | 'yanEkle' }>; kapat: () => void }) {
  const { duzen: dz } = r;
  const { bildir } = useBildirim();
  const a = dz.adimlar(s.urunId).find((x) => x.id === s.adimId);
  const sahip = dz.h.malzeme.get(s.urunId);
  if (!a || !sahip) return <BosPanel r={r} />;
  const giren = s.tur === 'girenEkle';
  const op = dz.h.op.get(a.opId);
  const sec = (m: Malzeme) => {
    const varOlan = giren ? girenTekrari(a, m.id, s.yerine) : null;
    if (varOlan !== null) {
      bildir('hata', girenTekrarIletisi(m.code));
      r.sec({ tur: 'giren', urunId: s.urunId, adimId: a.id, sira: varOlan, nid: '', miktar: a.ins[varOlan]?.qty ?? 0 });
      return;
    }
    let sira = s.yerine;
    const ok = dz.degistir(s.urunId, (l) => adimGuncelle(l, a.id, (x) => {
      if (giren) {
        if (sira !== null) return { ...x, ins: x.ins.map((g, i) => (i === sira ? { ...g, itemId: m.id } : g)) };
        sira = x.ins.length;
        return { ...x, ins: [...x.ins, { itemId: m.id, qty: 1, scrap: 0 }] };
      }
      if (sira !== null) return { ...x, outs: x.outs.map((g, i) => (i === sira ? { ...g, itemId: m.id } : g)) };
      sira = x.outs.length;
      return { ...x, outs: [...x.outs, { itemId: m.id, qty: 1, kind: 'yan' as const }] };
    }), `${m.code} ${giren ? 'giren' : 'yan ürün'} ${s.yerine !== null ? 'değişti' : 'eklendi'}`);
    if (ok && sira !== null) r.sec({ tur: giren ? 'giren' : 'yan', urunId: s.urunId, adimId: a.id, sira, nid: '', miktar: 1 });
  };
  return (
    <>
      <Baslik baslik={s.yerine !== null ? 'Malzemeyi değiştir' : giren ? 'Giren ekle' : 'Yan ürün ekle'} etiket={sahipEtiketi(sahip, `${op?.abbr ?? ''} ${String(a.seq)}`)} kapat={kapat} />
      {!giren && (
        <p className="tc-rr1-ipucu">Buraya yalnızca yan ürün eklenir: ana ürünle birlikte aynı adımdan çıkan ve başka bir yerde kullanılan ya da satılan ikinci ürün. Hurda rotada tanımlanmaz.</p>
      )}
      <MalzemeListesi liste={[...dz.h.malzeme.values()]} girdi={giren} haricId={giren ? sahip.id : null} sec={sec} etiket="Malzeme ara" />
      <MalzemeGit />
    </>
  );
}

function AdimEklePaneli({ r, s, kapat }: { r: RotaEkrani; s: Extract<Secim, { tur: 'adimEkle' }>; kapat: () => void }) {
  const { duzen: dz } = r;
  const sahip = dz.h.malzeme.get(s.urunId);
  if (!sahip) return <BosPanel r={r} />;
  const sonra = s.sonraId ? dz.adimlar(s.urunId).find((x) => x.id === s.sonraId) : undefined;
  const katilan = s.katilir ? dz.adimlar(s.urunId).find((x) => x.id === s.katilir) : undefined;
  return (
    <>
      <Baslik baslik="Adım ekle" etiket={sahipEtiketi(sahip)} kapat={kapat} />
      {/* Operasyon listesi tek yerdedir: "+" ile açılan liste ya da şemada palet (3295 a). Burada yalnız eklenecek yer ve yeni operasyon tanımı kalır. */}
      {s.dal && s.katilir && (
        <>
          <p className="tc-rr1-ipucu" data-parca="yeni-kol">
            Yeni bağımsız Dal {s.dal}: hiçbir adımı beklemeden rotanın başından başlar, {katilan ? `OP ${String(statuNo(katilan))}` : 'seçilen'} adımında ana hatta katılır. Paletten ilk adımını seç.
          </p>
          <p className="tc-rr1-ipucu" data-parca="yari-mamul-ipucu">Bu parça stoğa girecek ya da başka üründe de kullanılacaksa yarı mamul olarak açın.</p>
        </>
      )}
      {s.dal && !s.katilir && sonra && (
        <p className="tc-rr1-ipucu" data-parca="yeni-kol">
          Yeni Dal {s.dal}: OP {String(statuNo(sonra))} ardından çatallanır. Listeden ilk adımını seç; ardına eklenen adımlar da bu dala düşer.
        </p>
      )}
      <p className="tc-rr1-ipucu">{s.katilir ? '' : sonra ? `${String(sonra.seq)} numaralı adımdan sonra eklenecek. ` : 'Rotanın başına eklenecek. '}Açılan operasyon listesinden operasyona dokun; istasyon ve süreler katalogdan gelir.</p>
      {/* Operasyon tipi kataloğu İstasyonlar'da tanımlanır (1927 a); yeni tip orada açılınca palete gelir. */}
      <SahibindeDuzenle sahip="operasyon" metin="Yeni operasyonu İstasyonlar'da tanımla" />
    </>
  );
}

function YeniRotaPaneli({ r, kapat }: { r: RotaEkrani; kapat: () => void }) {
  const [q, setQ] = useState('');
  const [secilen, setSecilen] = useState<string | null>(null);
  const { duzen: dz } = r;
  const s = kucuk(q.trim());
  const adaylar = [...dz.h.malzeme.values()].filter((m) => (m.type === 'mamul' || m.type === 'yari') && dz.adimlar(m.id).length === 0
    && dz.revler(m.id).every((x) => x.status !== 'taslak' && x.status !== 'onay') && (!s || kucuk(`${m.code} ${m.name}`).includes(s)));
  const urun = secilen === null ? null : dz.h.malzeme.get(secilen) ?? null;
  // 3644: ürün seçilince rota türü ve adı, ürünün rotası varken açılan formla aynı formda sorulur.
  if (urun) {
    return (
      <>
        <Baslik baslik="Yeni rota" kapat={kapat} />
        <p className="tc-rr1-ipucu"><b>{urun.code}</b> {urun.name}</p>
        <YeniRotaFormu r={r} urunId={urun.id} rotalar={[]} kapat={() => { setSecilen(null); }} />
        <MalzemeGit />
      </>
    );
  }
  return (
    <>
      <Baslik baslik="Yeni rota" kapat={kapat} />
      <p className="tc-rr1-ipucu">Rotası olmayan yarı mamul ya da mamulü seç; sonra emir türünü ve adı seçersin.</p>
      <input className="tc-rr1-metin" type="search" value={q} placeholder="Ürün ara: kod ya da ad" aria-label="Ürün ara" onChange={(e) => { setQ(e.target.value); }} />
      <div className="tc-rr1-picklist">
        {adaylar.map((m) => (
          <button key={m.id} type="button" className="tc-rr1-pick" onClick={() => { setSecilen(m.id); }}>
            <span className={`tc-rr1-slot tc-rr1-slot-${m.type}`}>{turKisa(m.type)}</span><span className="tc-rr1-pn"><b>{m.code}</b> {m.name}</span>
          </button>
        ))}
        {adaylar.length === 0 && <p className="tc-rr1-ipucu">Rotası olmayan ürün yok.</p>}
      </div>
      <MalzemeGit />
    </>
  );
}

// 3252 b: numara sıradan verilir, kullanıcı yazmaz; araya eklenen adım sonrakileri kaydırır.
function YeniNumara({ no }: { no: number }) {
  return (
    <p className="tc-rr1-ipucu" data-parca="yeni-op-no">
      <Simge ad="tag" boyut="k" /> {`Kayıtta OP ${String(no)} olur; numaralar sıradan verilir (10, 20, 30).`}
    </p>
  );
}

function BosPanel({ r }: { r: RotaEkrani }) {
  return (
    <div className="tc-rr1-insp-empty">
      <h3>Düzenleme paneli</h3>
      <p className="tc-rr1-ipucu">Şemada bir operasyon kutusuna ya da malzeme kartına, tabloda bir satıra dokun; ayrıntıları burada {r.yetki.rotaYaz ? 'düzenlersin' : 'görürsün'}.</p>
      <ul className="tc-rr1-liste">
        <li>Rota değişiklikleri taslak revizyona yazılır; üstteki şeritte görünür ve geri alınabilir.</li>
        <li>Onaylanana kadar plan, Kanban ve emirler yürürlükteki rotayı kullanır.</li>
        <li>Tekerlek yakınlaştırır, sürükleyerek gezersin; sağ alttaki yardım tüm kısayolları gösterir.</li>
      </ul>
    </div>
  );
}

// Daraltılmış panelin şeridi (B-2482-R5): seçimin kısa adını gösterir, dokununca panel açılır. Seçim paneli kendiliğinden açmaz.
function secimAdi(r: RotaEkrani): string {
  const s = r.secim;
  const { h } = r.duzen;
  switch (s?.tur) {
    case undefined: return 'Seçim yok';
    case 'adim': {
      const a = r.duzen.adimlar(s.urunId).find((x) => x.id === s.adimId);
      const op = a ? h.op.get(a.opId) : undefined;
      return a ? `OP ${String(a.seq)} ${op?.name ?? ''}`.trim() : 'Adım';
    }
    case 'urun': return h.malzeme.get(s.urunId)?.code ?? 'Ürün';
    case 'giren': case 'girenEkle': return 'Giren';
    case 'yan': case 'yanEkle': return 'Yan ürün';
    case 'adimEkle': return 'Adım ekle';
    case 'yeniRota': return 'Yeni rota';
  }
}

export function PanelSeridi({ r, ac }: { r: RotaEkrani; ac: () => void }) {
  const ad = secimAdi(r);
  return (
    <button type="button" className="tc-rr1-insp-serit" onClick={ac} aria-label={`Düzenleme panelini aç: ${ad}`} title="Düzenleme panelini aç">
      <Simge ad="chev-left" boyut="k" />
      <span className="tc-rr1-insp-serit-ad">{ad}</span>
    </button>
  );
}

// Panel çekmecedir (2558): kapalıyken seçim sürer, yalnız panel görünmez; çift tıklama ya da düğme açar.
export function DuzenlemePaneli({ r, acik, kapat: paneliKapat }: { r: RotaEkrani; acik: boolean; kapat: () => void }) {
  const s = r.secim;
  // Başlıktaki çarpı çekmeceyi kapatır; seçim şemada kalır.
  const kapat = paneliKapat;
  const icerik = (() => {
    switch (s?.tur) {
      case undefined: return <BosPanel r={r} />;
      case 'urun': return <UrunPaneli r={r} s={s} kapat={kapat} />;
      case 'adim': return <AdimDuzeni key={`${s.urunId}|${s.adimId}`} r={r} s={s} kapat={kapat} />;
      case 'giren': case 'yan': return <KalemPaneli r={r} s={s} kapat={kapat} />;
      case 'girenEkle': case 'yanEkle': return <SecmeliPanel r={r} s={s} kapat={kapat} />;
      case 'adimEkle': return <AdimEklePaneli r={r} s={s} kapat={kapat} />;
      case 'yeniRota': return <YeniRotaPaneli r={r} kapat={kapat} />;
    }
  })();
  return (
    <aside id="tc-rr1-duzen" className={`tc-rr1-insp${s && acik ? '' : ' tc-rr1-kapali'}`} aria-label="Düzenleme paneli">
      {icerik}
    </aside>
  );
}

