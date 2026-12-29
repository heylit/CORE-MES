// Tür kuralları: kod düzeni, kart adı ve Açıklama 1-3 kalıbı, zorunlu alanlar, çakışma alanları. Firma kodu kutusu Mamul alanlarında da çizilir.
import { useEffect, useState } from 'react';
import { Dugme, Girdi, IsaretKutusu, Tablo, type Sutun } from '../../../../../ortak/arayuz/index.ts';
import type { Duzen } from '../duzen.ts';
import {
  CAKISMA_OZEL, CAKISMA_VARSAYILAN, KOD_TUR, TURLER, alanZorunlu, cakismaAlanAdi, firmaKodluTurler, hammaddeJetonlari, ticariJetonlari, turAlanlari, type Alan,
} from '../kaynak.ts';
import {
  CAKISMA_VARSAYILAN_ALANI, cakismaVarsayilanaDon, cakismaYaz, kalipYaz, kuralVarsayilanaDon, turKurali, varsayilanBirlesirMi, zorunluYaz,
} from '../islemler.ts';
import { BolumBasligi, Kutu, Secici } from '../parcalar.tsx';

const turAdi = (t: string) => TURLER[t]?.ad ?? t;

// 3399 a: firma kodu Sistem Ayarları > Firma kodları'ndadır; burada yalnız varsayılan ve seçilebilen kodlar gösterilir.
// Kart açılırken firma kodlu türde kod seçilir; boşsa varsayılan.
export function FirmaKodu({ d }: { d: Duzen; kilitli?: boolean }) {
  const genel = d.genel as { firmaKodu?: string; firmaKodlari?: { kod: string; ad: string }[] };
  const varsayilan = String(genel.firmaKodu ?? '');
  const kodlar = (genel.firmaKodlari ?? []).map((k) => k.kod).join(', ');
  const turler = firmaKodluTurler(d.b).map(turAdi).join(', ') || 'hiçbiri';
  return (
    <p className="tc-ma-yardim">
      Firma kodları <a href="/ayarlar?bolum=belge&konu=firma-kodlari">Sistem Ayarları &gt; Belge ve numaralar &gt; Firma kodları</a>'nda tanımlanır{varsayilan ? <>; varsayılan <b>{varsayilan}</b>{kodlar ? `, seçilebilenler ${kodlar}` : ''}</> : ': henüz kod yok'}.
      Firma kodlu türlerin ({turler}) yeni kartı açılırken kod seçilir ve {varsayilan || 'FİRMA'}-MM-00001 biçiminde kod alır (her firma ve tür kendi sırasıyla);
      kod yoksa tür-grup-sıra (MM-GRP-00001). Var olan kodlar değişmez.
    </p>
  );
}

type KalipYolu = 'ad' | 'ac0' | 'ac1' | 'ac2';
const KALIP_SINIRI = 200;
const kalipAdi = (yol: KalipYolu) => (yol === 'ad' ? 'Kart adı' : `Açıklama ${Number(yol.slice(2)) + 1}`);

function Kalip({ d, tur, yol, kayitli, odaklan }: { d: Duzen; tur: string; yol: KalipYolu; kayitli: string; odaklan: (y: KalipYolu) => void }) {
  const [deger, degerYaz] = useState(kayitli);
  useEffect(() => { degerYaz(kayitli); }, [kayitli]);
  return (
    <Girdi
      etiket={kalipAdi(yol)} maxLength={KALIP_SINIRI} autoComplete="off" placeholder="Boş: otomatik" disabled={d.ro} value={deger}
      onChange={(e) => degerYaz(e.target.value)} onFocus={() => odaklan(yol)}
      onBlur={() => { if (deger.trim() !== kayitli) d.degis(kalipYaz(d.v, tur, yol, deger)); }}
    />
  );
}

export function TurKurallari({ d }: { d: Duzen }) {
  const t = d.secim.kuralTur;
  const K = turKurali(d.v, t);
  const alanlar = turAlanlari(t, d.b);
  const ac = K.ac ?? [];
  const fk = firmaKodluTurler(d.b).includes(t);
  const firmaKodu = String((d.genel as { firmaKodu?: string }).firmaKodu ?? '');
  const ornekKod = firmaKodu && fk ? `${firmaKodu}-${KOD_TUR[t]}-00001` : `${KOD_TUR[t]}-GRP-00001`;
  const cs = new Set(Array.isArray(K.cakisma) ? K.cakisma : []);
  // Kart adı ve açıklama her türde; kalite, form, ölçü, durum ve yüzey yalnız hammaddede (kartın kendi alanları, 1879).
  const csSecenek = [...Object.keys(CAKISMA_OZEL).filter((k) => k === '_ad' || k === '_ac' || (t === 'hammadde' && k !== CAKISMA_VARSAYILAN_ALANI)), ...alanlar.map((a) => a.k)];
  const csVarsayilan = CAKISMA_VARSAYILAN[t] ?? '';
  const birlesir = varsayilanBirlesirMi(t);
  const varsayilanSecili = !cs.size || cs.has(CAKISMA_VARSAYILAN_ALANI);
  const seciliAdlar = [...cs].filter((k) => k !== CAKISMA_VARSAYILAN_ALANI).map((k) => cakismaAlanAdi(t, k, d.b)).join(', ');
  const varsayilanYaz = (secili: boolean) => {
    if (birlesir) d.degis(cakismaYaz(d.v, t, CAKISMA_VARSAYILAN_ALANI, secili));
    else if (secili) d.degis(cakismaVarsayilanaDon(d.v, t));
  };
  // 3476-2: hammaddenin seçimleri kartta türün alan listesinde değil, aile seçeneklerindedir; yer tutucuları ayrıca listelenir.
  const jetonlar = [['OTO', 'bu yerin otomatik değeri'], ['AD', 'kartın adı'], ...(t === 'hammadde' ? hammaddeJetonlari(d.b.t.FAMS) : alanlar.map((a) => [a.k, a.ad] as const))] as const;
  // 4522: ticari adımın bilgileri ayrı satırda; kartın kendi alanında aynı ad varsa o kalır (kalıp önce alanı okur).
  const ticari = ticariJetonlari(t).filter(([k]) => !jetonlar.some(([j]) => j === k));
  // 1948 a: yer tutucu, son odaklanan kalıbın sonuna eklenir ve hemen kaydedilir (kutudan çıkınca kaydedilen değer de aynı yoldan geçer).
  const [hedef, hedefYaz] = useState<KalipYolu>('ad');
  const kayitliKalip = (yol: KalipYolu) => (yol === 'ad' ? K.ad ?? '' : ac[Number(yol.slice(2))] ?? '');
  const jetonEkle = (k: string) => {
    const once = kayitliKalip(hedef).trim();
    const yeni = once ? `${once} {${k}}` : `{${k}}`;
    if (yeni.length > KALIP_SINIRI) { d.bildir('hata', `${kalipAdi(hedef)} kalıbı en çok ${String(KALIP_SINIRI)} karakter olabilir.`); return; }
    d.degis(kalipYaz(d.v, t, hedef, yeni));
  };

  const firmaTuru = (secili: boolean) => {
    const once = firmaKodluTurler(d.b);
    const l = once.filter((x) => x !== t);
    if (secili) l.push(t);
    d.genelYaz({ firmaKoduTurleri: l });
  };

  const zorunluSutunlari: Sutun<Alan>[] = [
    {
      anahtar: 'zorunlu', baslik: 'Zorunlu', hucre: (a) => (
        <input
          type="checkbox" aria-label={`${a.ad} zorunlu`} checked={alanZorunlu(t, a, d.b)} disabled={d.ro || (a.k === 'ad' && a.gerekli)}
          onChange={(e) => d.degis(zorunluYaz(d.v, t, a, e.target.checked))}
        />
      ),
    },
    { anahtar: 'alan', baslik: 'Alan', hucre: (a) => a.ad },
    { anahtar: 'varsayilan', baslik: 'Varsayılan', hucre: (a) => (a.gerekli ? 'zorunlu' : 'isteğe bağlı') },
  ];

  return (
    <>
      <BolumBasligi
        baslik="Ad, açıklama ve zorunlu alanlar"
        aciklama="Her tür için kod düzeni, kart adı ve Açıklama 1, 2, 3 kalıbı, zorunlu alanlar ve çakışma kontrolü. Boş kalıp bugünkü otomatik değeri verir; elle değiştirilmiş ad ve açıklama satırı kalıptan etkilenmez."
        eylem={!d.ro && <Dugme simge="rotate" onClick={() => d.degis(kuralVarsayilanaDon(d.v, t))}>Bu türü varsayılana döndür</Dugme>}
      />
      <Secici<string>
        satirlar={[{ anahtar: 'tur', baslik: 'Tür', secili: t, sec: (k) => d.sec({ kuralTur: k }), secenekler: Object.keys(KOD_TUR).map((k) => ({ deger: k, baslik: turAdi(k) })) }]}
        ozet={<>Seçili tür: <b>{turAdi(t)}</b></>}
      />
      <Kutu baslik="Kod düzeni">
        <IsaretKutusu etiket="Şirket kodu + tür + numara" checked={fk} disabled={d.ro} onChange={(e) => firmaTuru(e.target.checked)} />
        <p className="tc-ma-yardim">
          Yeni kartın kodu: <b>{ornekKod}</b>. {firmaKodu ? '' : 'Firma kodu yok; Sistem Ayarları > Belge ve numaralar > Firma kodları\'na eklenince seçili türler bu düzene geçer. '}Numara her tür için ayrı sıradır; var olan kodlar değişmez.
        </p>
        <FirmaKodu d={d} kilitli={d.ro} />
      </Kutu>
      <Kutu baslik="Kart adı ve açıklamalar">
        <div className="tc-ma-alanlar tc-ma-alanlar-genis">
          <Kalip key={`${t}-ad`} d={d} tur={t} yol="ad" kayitli={K.ad ?? ''} odaklan={hedefYaz} />
          {([0, 1, 2] as const).map((i) => <Kalip key={`${t}-ac${i}`} d={d} tur={t} yol={`ac${i}`} kayitli={ac[i] ?? ''} odaklan={hedefYaz} />)}
        </div>
        <p className="tc-ma-yardim">Kullanılabilir yer tutucular{d.ro ? ':' : <>; tıklanan <b>{kalipAdi(hedef)}</b> kalıbının sonuna eklenir:</>}</p>
        <div className="tc-ma-jetonlar" role="group" aria-label="Yer tutucular">
          {jetonlar.map(([k, ad]) => (
            <button
              key={k} type="button" className="tc-ma-jeton" disabled={d.ro} aria-label={`{${k}} ${ad}: ${kalipAdi(hedef)} kalıbına ekle`}
              onClick={() => { jetonEkle(k); }}
            ><code>{`{${k}}`}</code> {ad}
            </button>
          ))}
        </div>
        <p className="tc-ma-yardim">Ticari bilgilerden:</p>
        <div className="tc-ma-jetonlar" role="group" aria-label="Ticari bilgi yer tutucuları">
          {ticari.map(([k, ad]) => (
            <button
              key={k} type="button" className="tc-ma-jeton" disabled={d.ro} aria-label={`{${k}} ${ad}: ${kalipAdi(hedef)} kalıbına ekle`}
              onClick={() => { jetonEkle(k); }}
            ><code>{`{${k}}`}</code> {ad}
            </button>
          ))}
        </div>
        <p className="tc-ma-yardim">
          {t === 'hammadde'
            ? <>Örnek: Açıklama 3'e <code>{'{sertifika}; {ut}; {std}; {test}'}</code> yazılırsa sertifika ve UT öne geçer. Her satır Genel'deki azami uzunlukta kısaltılır; sığmazsa önce sondakiler düşer ve kart özeti hangilerinin düştüğünü söyler.</>
            : <>Örnek: <code>{'{OTO}; {musteri}'}</code> otomatik değerin sonuna müşteri kodunu ekler.</>}
          {(t === 'mamul' || t === 'yarimamul') && ' Bu türde otomatik Açıklama 3 müşteri kodunu zaten başta taşır.'}
        </p>
      </Kutu>
      <Kutu baslik="Zorunlu alanlar">
        {alanlar.length ? (
          <>
            <Tablo etiket={`${turAdi(t)} zorunlu alanları`} sutunlar={zorunluSutunlari} satirlar={alanlar} satirAnahtari={(a) => a.k} />
            <p className="tc-ma-yardim">Zorunlu alan boşken kart taslak olarak kaydedilir, onaya gönderilemez; aktif kartın düzenlenmesini durdurmaz. Excel şablonunda da zorunlu görünür. Ad alanı her zaman zorunludur.</p>
          </>
        ) : (
          <p className="tc-ma-yardim">Bu türün alanları {t === 'hammadde' ? 'aile, form ve ölçü adımlarından gelir' : 'kategoriye göre değişir'}; zorunlulukları türün kendi ayarlarındadır.</p>
        )}
      </Kutu>
      <Kutu baslik="Çakışma kontrolü">
        <p className="tc-ma-yardim">
          Seçilenlerin hepsi başka bir kartla aynıysa kart "aynı" sayılır ve kaydetmek için gerekçe istenir; harf, boşluk ve noktalama farkı yok sayılır. Eski / ERP kodu her zaman denetlenir.
          Seçim hem ekran uyarısını hem sunucunun mükerrer engelini belirler; kaydedince bu türün kartları yeni kurala göre yeniden denetlenir ve birbirine çakışan etkin kart varsa ayar kaydedilmez.
        </p>
        <div className="tc-ma-isaretler">
          <IsaretKutusu
            etiket={`Varsayılan kural (önerilen): ${csVarsayilan}`} checked={varsayilanSecili} disabled={d.ro || !cs.size}
            onChange={(e) => { varsayilanYaz(e.target.checked); }}
          />
          {csSecenek.map((k) => (
            <IsaretKutusu key={k} etiket={cakismaAlanAdi(t, k, d.b)} checked={cs.has(k)} disabled={d.ro} onChange={(e) => d.degis(cakismaYaz(d.v, t, k, e.target.checked))} />
          ))}
        </div>
        {cs.size > 0 && (
          <p className="tc-ma-uyari" role="status">
            {varsayilanSecili
              ? `Varsayılan kural ve ${seciliAdlar} birlikte aranır: hepsi aynı olan kart çakışır.`
              : `Varsayılan kural kapalı: yalnız ${seciliAdlar} aynı olan kartlar çakışır.`}
            {' '}Seçilenlerden biri boş olan kart hiç denetlenmez; kart sihirbazı bunu kayıttan önce gösterir.
          </p>
        )}
      </Kutu>
    </>
  );
}
