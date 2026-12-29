import { useReducer, useState } from 'react';
import { CokSatir, Dugme, Girdi, KalemTablosu, Pencere, Rozet, Secim, Simge, type KalemSutunu } from '../../../ortak/arayuz/index.ts';
import { S, backend, saveRequest, settings } from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { awardOrders, kademeSec, supName } from '../merkez/calc.ts';
import { onaylayabilir } from '../merkez/roles.ts';
import {
  degisenSatirTutari, degisiklikGovdesi, degisiklikHatalari, degisiklikTahmini, degisiklikTaslagiKur, type DSatir, type DTaslak,
} from '../merkez/siparis-degistir.ts';
import { siparisSekliKorunur, teslimYontemiEtiketi, yonteminSekli } from '../merkez/teslim-sekli.ts';
import { SIPARIS_PENCERESI, siparisDuzenleKapat } from '../merkez/siparis-penceresi.ts';
import { clone, fmtDate, money, numIn, parseNum } from '../merkez/util.ts';
import { Bolum, FirmaAdresi, FiyatNotu, PB_ADI, Sabit, odakla } from './SiparisVerPenceresi.tsx';
import './siparis-ver.css';

// 4467 (kullanıcı 14.12 07:06): siparişin içindeki "Siparişi düzenle" sayfanın altında panel değil, sipariş formunun aynı düzeninde
// üstte penceredir. Üst bilgiler (dış sipariş no, sipariş tarihi) bugünkü sipariş bilgisi kaydıyla; satırlar, vade, KDV, teslim yeri, teslim şekli
// ve notlar bugünkü sipariş değişikliği komutuyla (POST /siparis-degistir: gerekçe zorunlu, miktar artışı ve vade değişimi onaya
// düşer, Logo'da irsaliyeli siparişte miktar/fiyat/termin kilitli). Kurallar ve kesin sınıf sunucudadır; pencere yalnız tahmin gösterir.
export function SiparisDuzenlePenceresi() {
  const d = SIPARIS_PENCERESI.duzenle;
  const r = d ? S.requests[d.talepId] : undefined;
  const t = r && d ? degisiklikTaslagiKur(r, d.teklifId) : null;
  if (!r || !d || !t) return <Pencere acik={false} kapat={siparisDuzenleKapat} baslik="Siparişi düzenle">{null}</Pencere>;
  return <Govde key={`${r.id}:${d.teklifId}:${String(r.version ?? '')}`} r={r} ilk={t} />;
}

function Govde({ r, ilk }: { r: PurchaseRequest; ilk: DTaslak }) {
  const [t] = useState<DTaslak>(ilk);
  const [, yenile] = useReducer((x: number) => x + 1, 0);
  const [denendi, denendiYaz] = useState(false);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const o = awardOrders(r).find((x) => x.qid === t.quoteId);
  const a = r.award;
  const ust = a?.mode === 'split' ? a.orders?.[t.quoteId] : a;
  const [poNo, poNoYaz] = useState(ust?.poNo ?? '');
  const [tarih, tarihYaz] = useState(ust?.orderDate ?? '');
  const ustDegisti = poNo !== (ust?.poNo ?? '') || tarih !== (ust?.orderDate ?? '');
  const degis = (f: () => void) => { f(); yenile(); };
  const ro = t.kapali !== null;
  // Yöntem Kaydet'le yazılır: hemen yazılsaydı talebin sürümü artar, pencere yeniden kurulur ve girilenler silinirdi.
  const kayitliYontem = r.teslimYontemi ?? 'firma_getirir';
  const [yontem, yontemYaz] = useState(kayitliYontem);
  const yontemDegisti = yontem !== kayitliYontem;
  // Logo'dan alınan siparişte sunucu yalnız termin ve notu değiştirir; şekil orada yöntemi izlemez.
  const sekilKilitli = ro || o?.logo?.logodanAlindi === true;
  const sekilKorunur = siparisSekliKorunur(t.baslik.teslimSekli, t.ilkBaslik.teslimSekli);
  const yontemSec = (yeni: typeof kayitliYontem) => {
    yontemYaz(yeni);
    if (!sekilKilitli && !sekilKorunur) t.baslik.teslimSekli = yeni === kayitliYontem ? t.ilkBaslik.teslimSekli : yonteminSekli(yeni, t.ilkBaslik.teslimSekli);
  };
  const x = degisiklikTahmini(t);
  const hatalar = degisiklikHatalari(t);
  const hatali = new Set(denendi ? hatalar.map((h) => h.alan) : []);
  const kilit = t.irsaliyeli || ro;
  const sup = o ? S.suppliers[o.supplierId] : undefined;
  const onayaGider = x.nedenler.length > 0;
  const satirDegisti = x.ogeler.length > 0;

  const kaydet = async () => {
    denendiYaz(true);
    if (!satirDegisti && !ustDegisti && !yontemDegisti) return;
    if (satirDegisti && hatalar.length) { odakla(hatalar[0]!.alan); return; }
    gonderiliyorYaz(true);
    if (ustDegisti && a) {
      // Bugünkü "Sipariş bilgisini güncelle" kaydı (talebin sipariş başlığı); satır değişikliğinden bağımsızdır.
      const n = clone(r);
      const hedef = n.award!.mode === 'split' ? n.award!.orders![t.quoteId]! : n.award!;
      hedef.poNo = poNo.trim(); hedef.orderDate = tarih || hedef.orderDate;
      saveRequest(n, 'Sipariş bilgileri güncellendi');
    }
    if (satirDegisti) {
      const sonuc = await backend.siparisDegistir(r.id, degisiklikGovdesi(t, yontemDegisti ? yontem : undefined));
      if (!sonuc) { gonderiliyorYaz(false); return; }
    }
    // Siparişte başka değişiklik yoksa yöntem kendi ucuyla, gerekçesiz yazılır.
    if (yontemDegisti && !satirDegisti && !(await backend.teslimYontemi(r.id, yontem))) { gonderiliyorYaz(false); return; }
    gonderiliyorYaz(false);
    siparisDuzenleKapat();
  };

  const sutunlar: KalemSutunu[] = [
    { anahtar: 'kalem', baslik: 'Malzeme / hizmet', genislik: 'genis' },
    { anahtar: 'gelen', baslik: 'Teslim alınan', genislik: 'kisa', hizala: 'sag' },
    { anahtar: 'miktar', baslik: 'Miktar', genislik: 'kisa', hizala: 'sag', zorunlu: true },
    { anahtar: 'fiyat', baslik: 'Birim fiyat', genislik: 'kisa', hizala: 'sag', zorunlu: true },
    { anahtar: 'tutar', baslik: 'Tutar', genislik: 'kisa', hizala: 'sag' },
    { anahtar: 'termin', baslik: 'Teslim tarihi', genislik: 'orta', zorunlu: true },
  ];
  const eski = (deg: boolean, metin: string) => (deg ? <small className="sa-sv-soluk"><span className="sr-only">önceki değer </span><del>{metin}</del></small> : null);
  const kalemler = (
    <KalemTablosu<DSatir>
      etiket="Sipariş satırları" sutunlar={sutunlar} satirlar={t.satirlar} satirAnahtari={(s) => s.itemId}
      ayrinti={(s, i) => (
        <span className="sa-sv-notlar">
          <Girdi etiket="Satır notu" name={`sd-n-${String(i)}`} maxLength={500} value={s.note} disabled={ro || s.iptal} onChange={(e) => degis(() => { s.note = e.target.value; })} />
          {!kilit && s.received <= 0 && s.iade && <small>Gelen mal iade edildi; satır silinmez. Yenisi gelmeyecekse sipariş Logo'dayken "Kalanı kapat" kullanılır.</small>}
          {!kilit && (s.received > 0 || !s.iade) && (
            <Dugme tur={s.iptal ? 'ikincil' : 'tehlike'} simge={s.iptal ? 'rotate' : 'x'} onClick={() => degis(() => {
              s.iptal = !s.iptal;
              if (!s.iptal) Object.assign(s, { qty: s.ilk.qty, price: s.ilk.price, exp: s.ilk.exp, note: s.ilk.note });
            })}>{s.iptal ? 'İptali geri al' : s.received > 0 ? 'Kalanı iptal et' : 'Satırı iptal et'}</Dugme>
          )}
        </span>
      )}
      ayrintiOzeti={(s) => (s.iptal ? 'İptal edilecek' : s.note ? `Not: ${s.note}` : 'Satır notu, iptal')}
      ayrintiAcik={(s) => s.iptal}
      hucre={(s, i, k) => {
        const n = String(i);
        const kademe = s.price === null || Number.isNaN(s.qty) ? null : kademeSec(s.price, s.basamaklar, s.iptal ? s.received : s.qty);
        switch (k) {
          case 'kalem': return <span className="sa-sv-kalem"><b>{s.name}</b>{s.iptal && <Rozet ton="hata" gorunum="cizgi">{s.received > 0 ? 'iptal: teslim alınana iner' : 'iptal edilecek'}</Rozet>}</span>;
          case 'gelen': return `${numIn(s.received)} ${s.unit}`;
          case 'miktar': return (
            <span className="sa-sv-fiyat">
              <input id={`sd-m-${n}`} className="sa-sv-sayi" inputMode="decimal" aria-label={`${s.name} miktar`} value={Number.isNaN(s.qty) ? '' : numIn(s.qty)} disabled={kilit || s.iptal}
                aria-invalid={hatali.has(`sd-m-${n}`) || undefined} onChange={(e) => degis(() => { s.qty = parseNum(e.target.value) ?? NaN; })} />
              {eski(Math.abs(s.qty - s.ilk.qty) > 0.00005 && !s.iptal, numIn(s.ilk.qty))}
              <small>{s.unit}{s.received > 0 ? ` · en az ${numIn(s.received)}` : ''}</small>
            </span>
          );
          case 'fiyat': return (
            <span className="sa-sv-fiyat">
              <input id={`sd-p-${n}`} className="sa-sv-sayi" inputMode="decimal" aria-label={`${s.name} birim fiyat`} value={s.price === null ? '' : numIn(s.price)} disabled={kilit || s.iptal || (s.basamaklar?.length ?? 0) > 0}
                aria-invalid={hatali.has(`sd-p-${n}`) || undefined} onChange={(e) => degis(() => { s.price = parseNum(e.target.value); })} />
              {eski(s.price !== s.ilk.price && !s.iptal, s.ilk.price === null ? '–' : numIn(s.ilk.price))}
              <FiyatNotu parcalar={[t.currency, s.iskonto ? `%${numIn(s.iskonto)} satır isk.` : '', t.iskonto ? `%${numIn(t.iskonto)} isk.` : '', kademe?.tier === undefined ? '' : `${numIn(kademe.tier)}+ ${s.unit}: ${numIn(kademe.unit)}`]} />
            </span>
          );
          case 'tutar': { const n = degisenSatirTutari({ qty: s.iptal ? s.received : s.qty, price: s.price, basamaklar: s.basamaklar, iskonto: s.iskonto }, t.iskonto); return <span className="num">{n === null ? '–' : money(n, t.currency)}</span>; }
          case 'termin': return (
            <span className="sa-sv-kalem">
              <input id={`sd-t-${n}`} type="date" className="sa-sv-tarih" aria-label={`${s.name} termin`} value={s.exp} disabled={kilit || s.iptal}
                aria-invalid={hatali.has(`sd-t-${n}`) || undefined} onChange={(e) => degis(() => { s.exp = e.target.value; })} />
              {eski(s.exp !== s.ilk.exp && !s.iptal, s.ilk.exp ? fmtDate(s.ilk.exp) : 'siparişin')}
            </span>
          );
          default: return null;
        }
      }}
    />
  );

  const eylem = (
    <div className="sa-sv-eylem">
      {/* Gerekçe hatası alanın altında yazar; listede ikinci kez yazılmaz. */}
      {denendi && satirDegisti && hatalar.some((h) => h.alan !== 'sd-gerekce') && (
        <ul className="sa-sv-hatalar" role="alert">{hatalar.filter((h) => h.alan !== 'sd-gerekce').map((h) => <li key={h.alan + h.ileti}><Simge ad="alert" boyut="k" /> {h.ileti}</li>)}</ul>
      )}
      {denendi && !satirDegisti && !ustDegisti && !yontemDegisti && <p className="sa-sv-onay" role="status">Değişiklik yok.</p>}
      {satirDegisti && (
        <p className="sa-sv-onay" aria-live="polite">
          <Rozet ton={onayaGider ? 'uyari' : 'tamam'}>{onayaGider ? (onaylayabilir() && settings().dortGoz === false ? 'dört gözsüz' : 'onaya gider') : 'onaysız, izli'}</Rozet>{' '}
          {onayaGider ? `${x.nedenler.join('; ')}. Onaylanana kadar sipariş R${String(t.no)} hâliyle geçerli.` : `Kayıtla sipariş R${String(t.no + 1)} olur.`}
          {' '}Tutar {x.once === null || x.sonra === null ? 'hesaplanamadı' : `${money(x.once, t.currency)} → ${money(x.sonra, t.currency)}`} <small>(KDV hariç; kesin sınıfı sunucu verir)</small>
        </p>
      )}
      <div className="sa-sv-dugmeler">
        <Dugme tur="ikincil" onClick={siparisDuzenleKapat}>Vazgeç</Dugme>
        {!ro && <Dugme tur="birincil" simge="check" yukleniyor={gonderiliyor} onClick={() => { void kaydet(); }}>{onayaGider ? 'Onaya gönder' : 'Kaydet'}</Dugme>}
      </div>
    </div>
  );

  const govde = (
    <div className="sa-sv sa-sv-a">
      {ro && <p className="sa-sv-onay" role="note"><Rozet ton="hata">salt okunur</Rozet> {t.kapali}</p>}
      {t.irsaliyeli && <p className="sa-sv-onay" role="note"><Rozet ton="uyari">Logo'da irsaliyeli</Rozet> Miktar, fiyat, termin, satır iptali, vade ve KDV değişmez; yalnız notlar, teslim yeri, yöntemi ve şekli.</p>}
      <Bolum baslik="Sipariş" not={<Rozet ton="bilgi" gorunum="cizgi">{`R${String(t.no)}`}</Rozet>}>
        <Sabit etiket="Sipariş no" deger={o?.orderNo || ''} />
        <Girdi etiket="Sipariş tarihi" type="date" value={tarih} disabled={ro} onChange={(e) => { tarihYaz(e.target.value); }} />
        <Sabit etiket="Teklif talep no" deger={r.rfqNo ?? ''} />
        <Girdi etiket="Tedarikçi sipariş no" maxLength={40} value={poNo} disabled={ro} onChange={(e) => { poNoYaz(e.target.value); }} />
      </Bolum>
      <Bolum baslik="Tedarikçi">
        <Sabit etiket="Firma" deger={o ? supName(o.q) : t.firma} genis />
        <Sabit etiket="Cari kodu" deger={sup?.cariKodu ?? ''} />
        <Sabit etiket="E-posta" deger={sup?.email ?? ''} />
        <FirmaAdresi firmaId={o?.q.supplierId ?? ''} tur="belge" deger={t.baslik.tedarikciAdresi} disabled={ro} yaz={(v) => { degis(() => { t.baslik.tedarikciAdresi = v; }); }} />
      </Bolum>
      <Bolum baslik="Ödeme ve teslimat" {...(t.baslik.payDays !== t.ilkBaslik.payDays ? { not: `Vade önceki ${String(t.ilkBaslik.payDays)} gün; değişiklik onaya gider` } : {})}>
        <Sabit etiket="Para birimi" deger={PB_ADI[t.currency] ?? t.currency} />
        <Girdi etiket="Vade (gün)" name="sd-vade" type="number" min={0} max={3650} value={String(t.baslik.payDays)} disabled={kilit}
          {...(t.baslik.payDays !== t.ilkBaslik.payDays ? { className: 'sa-sv-degisti' } : {})}
          onChange={(e) => degis(() => { t.baslik.payDays = Math.max(0, Math.round(parseNum(e.target.value) ?? 0)); })} />
        <Girdi etiket="KDV oranı (%)" name="sd-kdv" inputMode="decimal" value={t.baslik.kdv} disabled={kilit} placeholder="Boş: genel oran"
          {...(hatali.has('sd-kdv') ? { hata: 'KDV oranı geçersiz (örn. 20).' } : {})}
          onChange={(e) => degis(() => { t.baslik.kdv = e.target.value.trim(); })} />
        <Sabit etiket="Beklenen teslim" deger={o?.expectedDate ? fmtDate(o.expectedDate) : ''} />
        <div className="sa-sv-iki"><Girdi etiket="Teslim yeri" name="sd-yer" maxLength={200} value={t.baslik.teslimYeri} disabled={ro} onChange={(e) => degis(() => { t.baslik.teslimYeri = e.target.value; })} /></div>
        <FirmaAdresi firmaId={o?.q.supplierId ?? ''} tur="teslim" deger={t.baslik.teslimYeri} disabled={ro} yaz={(v) => { degis(() => { t.baslik.teslimYeri = v; }); }} />
        <Secim etiket={teslimYontemiEtiketi(r)} value={yontem} disabled={ro}
          secenekler={[{ deger: 'firma_getirir', baslik: 'Tedarikçi getirir' }, { deger: 'biz_alacagiz', baslik: 'Biz alacağız' }]}
          onChange={(e) => { yontemSec(e.target.value as typeof kayitliYontem); }} />
        <Girdi etiket="Teslim şekli" name="sd-sekil" maxLength={200} value={t.baslik.teslimSekli} disabled={sekilKilitli} placeholder="Örn. DAP"
          {...(t.baslik.teslimSekli.trim() !== t.ilkBaslik.teslimSekli ? { className: 'sa-sv-degisti' } : {})}
          {...(!sekilKilitli && sekilKorunur ? { ipucu: 'Elle yazıldı; yöntem değişince değişmez.' } : {})}
          onChange={(e) => degis(() => { t.baslik.teslimSekli = e.target.value; })} />
      </Bolum>
      {kalemler}
      <div className="sa-sv-alt">
        <div className="sa-sv-notlar">
          <CokSatir etiket="Sipariş notu" ipucu="Tedarikçiye gider, Sipariş Emri'nde yazar" maxLength={2000} rows={2} value={t.baslik.tedarikciNotu} disabled={ro}
            onChange={(e) => degis(() => { t.baslik.tedarikciNotu = e.target.value; })} />
          <CokSatir etiket="İç not" ipucu="Tedarikçi görmez" maxLength={2000} rows={2} value={t.baslik.icNot} disabled={ro} onChange={(e) => degis(() => { t.baslik.icNot = e.target.value; })} />
        </div>
        <div className="sa-sv-notlar">
          <CokSatir name="sd-gerekce" etiket="Gerekçe" required={satirDegisti} maxLength={500} rows={2} value={t.gerekce} disabled={ro}
            ipucu="Satır, vade, KDV, teslim yeri, teslim şekli ya da not değişikliğinde zorunlu; geçmişe yazılır"
            {...(hatali.has('sd-gerekce') ? { hata: 'Gerekçe zorunlu.' } : {})} onChange={(e) => degis(() => { t.gerekce = e.target.value; })} />
          <Girdi etiket="Tedarikçi teyidi" maxLength={200} value={t.teyitKisi} disabled={ro} placeholder="Örn. telefon, satış temsilcisi" onChange={(e) => degis(() => { t.teyitKisi = e.target.value; })} />
          <Girdi etiket="Teyit tarihi" type="date" value={t.teyitTarihi} disabled={ro} onChange={(e) => degis(() => { t.teyitTarihi = e.target.value; })} />
        </div>
      </div>
    </div>
  );
  return (
    <Pencere acik kapat={siparisDuzenleKapat} baslik={`Siparişi düzenle · ${o?.orderNo || t.etiket}`} tur="yan" genis alt={eylem}>
      {govde}
    </Pencere>
  );
}
