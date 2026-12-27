import { Fragment, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { HazirlikSablonuCevabi, HazirlikSablonuYazCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, Kart, Rozet, Simge, TabloYanCubuk, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { maddeGorunumu, useHazirlikMaddeleri } from './hazirlik-maddeleri.ts';
import {
  gondermeHali, gondermeIlkHali, gondermeIsaretle, grupHali, gruplar, gruplariSuz, grupIcinde, hal, isaretle, kaydedilecekler, kilitli, oneriYukle,
  turAnahtari, VARSAYILAN_GRUP, type GondermeHali, type GondermeIsaretleri, type Isaretler, type Madde, type Tur,
} from './sablon-tablosu.ts';
import { GONDERME_MADDE_ADI, GONDERME_MADDELERI } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import { useYapisikBoy } from './yapisik-boy.ts';
import { YeniMaddePenceresi } from './YeniMaddePenceresi.tsx';
import './hazirlik-sablonu.css';

// 3688: hazırlık şablonu (Adım Durumu › Hazırlık şablonu). Operasyon türüne göre hangi maddenin gerekli olduğu; kaydet yeni sürüm yazar, geçmiş silinmez.
// Gerekli olmayan madde o türün adımında "Gerekmez" görünür. Yazma yetkisi sunucudan gelir (yazar); yetkisizde yalnız okunur.
// 3739: madde ayarı yetkisi olan yeni hazırlık maddesi ekler. 3740: durduran madde varsayılan gerekli ve kilitlidir; yalnız müdür (durduranAcabilir)
// gerekçe yazarak kapatır. 3948: önerilen liste "Önerileni yükle" ile işaretlere gelir, kendiliğinden yazılmaz.
// 4076-2: bütün türler tek tabloda (satır tür, sütun madde); türler önerilen liste adıyla gruplanır, grup satırı gruptaki bütün türleri birlikte
// değiştirir. Kayıt değişen her türe kendi beklenen sürümüyle ayrı istek gönderir; birinin hatası ötekileri geri almaz, hatalı türün işaretleri kalır.
const sablonAnahtari = ['uretim-emirleri', 'hazirlik-sablonu'] as const;
const GEREKCE_EN_COK = 450;
const YAYIN_KAPATMA = 'Kapatmak yalnız denetimi kaldırır; iş yine terminale gönderilir.';

// 4627: Hazırlık sayfasında listeden "Şablon" ile gelince arama o türün adıyla açılır.
export function HazirlikSablonu({ ilkArama = '' }: { ilkArama?: string } = {}) {
  const sorgu = useQuery({ queryKey: sablonAnahtari, queryFn: () => api.get<HazirlikSablonuCevabi>('/hazirlik-sablonu') });
  const [yeniMadde, yeniMaddeYaz] = useState(false);
  const maddeler = useHazirlikMaddeleri();
  const ekleyebilir = useOturum().data?.islemler.includes('uretim-emirleri.hazirlik-ayar') === true;
  if (sorgu.isPending || maddeler.isPending) return <Kart><DurumKutusu durum="yukleniyor" /></Kart>;
  if (sorgu.isError) return <Kart><DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Şablon alınamadı.')} yenile={() => { void sorgu.refetch(); }} /></Kart>;
  if (sorgu.data.turler.length === 0) return <Kart><DurumKutusu durum="bos" mesaj="Operasyon türü yok." /></Kart>;
  return (
    <Kart baslik="Hazırlık şablonu" simge="list" sag={ekleyebilir && <Dugme className="tc-hs-yeni" simge="plus" onClick={() => { yeniMaddeYaz(true); }}>Yeni madde</Dugme>}>
      <p className="tc-hs-not">Satır operasyon türü, sütun hazırlık maddesi. İşaretli madde o türün adımlarında gereklidir; işaretsiz madde “Gerekmez” görünür. Grup satırındaki kutu o gruptaki bütün türleri birlikte değiştirir; “·” o türde geçerli olmayan madde. Kilitli madde başlatmayı durdurur; yalnız müdür gerekçe yazarak kapatabilir.</p>
      <Tablo ilkArama={ilkArama} veri={sorgu.data} maddeler={(maddeler.data?.maddeler ?? []).filter((m) => m.acik)} gorunum={maddeGorunumu(maddeler.data?.maddeler)} />
      {yeniMadde && <YeniMaddePenceresi sonraki={Math.min(999, (maddeler.data?.maddeler.at(-1)?.sira ?? 0) + 10)} kapat={() => { yeniMaddeYaz(false); }} />}
    </Kart>
  );
}

function Tablo({ ilkArama, veri, maddeler, gorunum }: { ilkArama: string; veri: HazirlikSablonuCevabi; maddeler: readonly Madde[]; gorunum: ReturnType<typeof maddeGorunumu> }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { yazar, durduranAcabilir, turler } = veri;
  const [isaret, isaretYaz] = useState<Isaretler>({});
  const [gonderme, gondermeYaz] = useState<GondermeIsaretleri>({});
  const [arama, aramaYaz] = useState(ilkArama);
  const [kapali, kapaliYaz] = useState<ReadonlySet<string>>(new Set());
  const [gerekce, gerekceYaz] = useState('');
  const [hatalar, hatalarYaz] = useState<{ tur: string; mesaj: string }[]>([]);
  const [mesgul, mesgulYaz] = useState(false);
  const cubukBoyu = useYapisikBoy('--hs-cubuk-boy');
  // Tür başına istek kimliği: sonucu bilinmeyen hatadan sonra aynı türün yeniden gönderimi aynı kimlikle gider; reddedilende (4xx) yenilenir.
  const kimlikler = useRef(new Map<string, string>());

  const tumGruplar = gruplar(turler);
  const gorunen = gruplariSuz(tumGruplar, arama);
  const kayitlar = kaydedilecekler(turler, maddeler, isaret, gonderme);
  const farkToplam = kayitlar.reduce((t, k) => t + k.fark, 0);
  const kapanan = new Set(kayitlar.flatMap((k) => k.durduranKapanan));
  const durduranKapanan = kapanan.size > 0;
  const neden = kayitlar.length === 0 ? 'Değişiklik yok.' : durduranKapanan && gerekce.trim() === '' ? 'Başlatmayı durduran maddeyi kapatmak için gerekçe yazın.' : null;
  const ad = (m: Madde) => gorunum.ad(m.kod, m.ad);
  const kisa = (m: Madde) => gorunum.kisa(m.kod, m.ad);

  const degistir = (hedef: readonly Tur[], m: Madde, deger: boolean) => { isaretYaz((i) => isaretle(i, hedef, m, deger, durduranAcabilir)); };
  const oneriAl = (hedef: readonly Tur[]) => {
    isaretYaz((i) => oneriYukle(i, hedef, maddeler, durduranAcabilir));
    if (gerekce.trim() === '') gerekceYaz('Önerilen liste');
  };
  const vazgec = () => { isaretYaz({}); gondermeYaz({}); gerekceYaz(''); hatalarYaz([]); };
  const grupAcKapa = (g: string) => { kapaliYaz((k) => { const y = new Set(k); if (y.has(g)) y.delete(g); else y.add(g); return y; }); };

  const kaydet = async () => {
    mesgulYaz(true);
    const yeniHatalar: { tur: string; mesaj: string }[] = [];
    const yazilan: string[] = [];
    for (const k of kayitlar) {
      const anahtar = turAnahtari(k.tur);
      const kimlik = kimlikler.current.get(anahtar) ?? yeniIstekKimligi();
      kimlikler.current.set(anahtar, kimlik);
      try {
        await api.put<HazirlikSablonuYazCevabi>(`/hazirlik-sablonu/${anahtar}`, { ...k.govde, gerekce: gerekce.trim() === '' ? null : gerekce.trim() }, { istekKimligi: kimlik });
        kimlikler.current.delete(anahtar);
        yazilan.push(anahtar);
      } catch (x) {
        if (!yenidenDenenebilirMi(x)) kimlikler.current.delete(anahtar);
        yeniHatalar.push({ tur: k.tur.ad, mesaj: hataIletisi(x, 'Şablon kaydedilmedi.') });
      }
    }
    // Yazılan türün işaretleri düşer (sunucudaki yeni sürüm gösterilir); yazılamayanın işaretleri kalır, kişi görerek karar verir.
    isaretYaz((i) => Object.fromEntries(Object.entries(i).filter(([a]) => !yazilan.includes(a))));
    gondermeYaz((g) => Object.fromEntries(Object.entries(g).filter(([a]) => !yazilan.includes(a))));
    hatalarYaz(yeniHatalar);
    if (yeniHatalar.length === 0) gerekceYaz('');
    if (yazilan.length > 0) bildir('tamam', `Şablon ${String(yazilan.length)} türe yeni sürüm olarak kaydedildi.`);
    await Promise.all([istemci.invalidateQueries({ queryKey: sablonAnahtari }), istemci.invalidateQueries({ queryKey: anahtarlar.hepsi })]);
    mesgulYaz(false);
  };

  const hucre = (t: Tur, m: Madde) => {
    if (!grupIcinde(m, t)) return <td key={m.kod} className="tc-hs-yok"><span aria-label={`${t.ad}: ${ad(m)} bu türde geçerli değil`}>·</span></td>;
    const deger = hal(m, t, isaret);
    const degisti = isaret[turAnahtari(t)]?.[m.kod] !== undefined && deger !== (t.satirlar.find((s) => s.madde === m.kod)?.gerekli ?? grupIcinde(m, t));
    return (
      <td key={m.kod} data-degisti={degisti ? '' : undefined}>
        <label className="tc-hs-kutu">
          <input type="checkbox" aria-label={`${t.ad}: ${ad(m)}`} checked={deger} disabled={!yazar || mesgul || kilitli(m, t, isaret, durduranAcabilir)}
            onChange={(o) => { degistir([t], m, o.target.checked); }} />
        </label>
      </td>
    );
  };
  const grupHucresi = (g: { ad: string; turler: Tur[] }, m: Madde) => {
    const h = grupHali(m, g.turler, isaret);
    if (h === null) return <td key={m.kod} className="tc-hs-yok">·</td>;
    const hepsiKilitli = g.turler.filter((t) => grupIcinde(m, t)).every((t) => kilitli(m, t, isaret, durduranAcabilir));
    return (
      <td key={m.kod}>
        <label className="tc-hs-kutu">
          <input type="checkbox" aria-label={`${g.ad} grubundaki bütün türler: ${ad(m)}`} checked={h === 'hepsi'} disabled={!yazar || mesgul || (h === 'hepsi' && hepsiKilitli)}
            ref={(o) => { if (o) o.indeterminate = h === 'karisik'; }} onChange={() => { degistir(g.turler, m, h !== 'hepsi'); }} />
        </label>
      </td>
    );
  };
  const turSatiri = (t: Tur) => (
    <tr key={turAnahtari(t)}>
      <th scope="row" className="tc-hs-tur">
        <span className="tc-hs-tur-ad">{t.ad}</span>
        {t.surum === null ? <Rozet ton="uyari" gorunum="cizgi">şablon yok</Rozet> : <small title={[t.kisiAdi, t.gerekce].filter(Boolean).join(' · ')}>v{t.surum}</small>}
      </th>
      {maddeler.map((m) => hucre(t, m))}
    </tr>
  );

  return (
    <div className="tc-hs">
      <div className="tc-hs-ust">
        <Girdi etiket="Ara" type="search" placeholder="Tür ya da grup" value={arama} onChange={(o) => { aramaYaz(o.target.value); }} />
        {yazar && <Dugme simge="list" disabled={mesgul} onClick={() => { oneriAl(turler); }}>Bütün türlere önerileni yükle</Dugme>}
      </div>
      <div className="tc-tablo-kap tc-hs-kaydir" data-kaydir="" role="region" aria-label="Hazırlık şablonu tablosu" tabIndex={0}>
        <table className="tc-hs-tablo">
          <caption className="tc-hs-gizli">Satır operasyon türü, sütun hazırlık maddesi.</caption>
          <thead>
            <tr>
              <th scope="col" className="tc-hs-tur">Operasyon türü</th>
              {maddeler.map((m) => (
                <th scope="col" key={m.kod} title={m.kod === 'yayin' ? `${ad(m)}. ${YAYIN_KAPATMA}` : ad(m)}>
                  <span className="tc-hs-dikey">{m.durduran && <Simge ad="lock" boyut="k" />}{kisa(m)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {gorunen.map((g) => {
              const tek = g.ad === VARSAYILAN_GRUP && g.turler.length === 1;
              if (tek) return g.turler.map(turSatiri);
              const acik = !kapali.has(g.ad) || arama.trim() !== '';
              return (
                <Fragment key={g.ad}>
                  <tr className="tc-hs-grup">
                    <th scope="row" className="tc-hs-tur">
                      <span className="tc-hs-grup-ust">
                        <button type="button" className="tc-hs-grup-ad" aria-label={`${g.ad}, ${g.turler.length} tür`} aria-expanded={acik} onClick={() => { grupAcKapa(g.ad); }}>
                          <Simge ad={acik ? 'down' : 'chev-right'} boyut="k" /><span className="tc-hs-grup-metin">{g.ad}<small>{g.turler.length} tür</small></span>
                        </button>
                        {yazar && g.turler.some((t) => t.oneri !== null) && (
                          <Dugme className="tc-hs-oneri-dugme" disabled={mesgul} aria-label={`${g.ad}: önerileni yükle`} title="Önerileni yükle" onClick={() => { oneriAl(g.turler); }}>Öneri</Dugme>
                        )}
                      </span>
                    </th>
                    {maddeler.map((m) => grupHucresi(g, m))}
                  </tr>
                  {acik && g.turler.map(turSatiri)}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <TabloYanCubuk />
      </div>
      {gorunen.length === 0 && <p className="tc-hs-not">Aramaya uyan tür yok.</p>}
      <GondermeTablosu turler={gorunen.flatMap((g) => g.turler)} gonderme={gonderme} kilitli={!yazar || mesgul}
        degistir={(t, m, d) => { gondermeYaz((g) => gondermeIsaretle(g, t, m, d)); }} />
      {hatalar.length > 0 && (
        <div className="tc-hs-uyari" role="alert">
          <span>{hatalar.length} tür kaydedilmedi; işaretleri korundu.</span>
          <ul>{hatalar.map((h) => <li key={h.tur}><b>{h.tur}</b>: {h.mesaj}</li>)}</ul>
          <Dugme onClick={() => { vazgec(); void istemci.invalidateQueries({ queryKey: sablonAnahtari }); }}>Güncel şablonu yükle (işaretlerim silinir)</Dugme>
        </div>
      )}
      {/* Kayıt çubuğu yalnız kaydedilecek değişiklik varken çıkar; boşken tablonun altını örtmesin. */}
      {!yazar ? <p className="tc-hs-not">Şablonu yalnız yetkili kişiler değiştirebilir.</p> : (kayitlar.length > 0 || mesgul) && (
        <div className="tc-hs-cubuk" ref={cubukBoyu} role="region" aria-label="Kaydedilmemiş değişiklikler">
          <p className="tc-hs-alt-ozet" role="status">{`${String(kayitlar.length)} türde ${String(farkToplam)} değişiklik`}</p>
          {durduranKapanan && <p className="tc-hs-durdur-uyari" role="status">{[...kapanan].some((m) => m !== 'yayin') && 'Durduran madde kapanıyor; o türlerde adım bu madde olmadan başlar. '}{kapanan.has('yayin') && `Terminale gönderildi: ${YAYIN_KAPATMA}`}</p>}
          <CokSatir etiket={durduranKapanan ? 'Gerekçe (zorunlu)' : 'Gerekçe (isteğe bağlı)'} rows={1} maxLength={GEREKCE_EN_COK} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
          <div className="tc-hs-dugmeler">
            <Dugme disabled={mesgul} onClick={vazgec}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="check" disabled={neden !== null} yukleniyor={mesgul} title={neden ?? undefined} onClick={() => { void kaydet(); }}>
              {kayitlar.length === 0 ? 'Kaydet' : `${String(kayitlar.length)} türe kaydet`}
            </Dugme>
          </div>
          {neden !== null && kayitlar.length > 0 && <span className="tc-hs-not" role="status">{neden}</span>}
        </div>
      )}
    </div>
  );
}

// 4471: gönderirken eksik bilgi (Üretim kuralları "Gönderirken" satırları) bu türde gerekli mi. Satırsız tür işin türünün kuralına uyar.
const GONDERME_SECIMI: readonly (readonly [string, string, GondermeHali])[] = [['tur', 'İş türünün kuralı', null], ['evet', 'Gerekli', true], ['hayir', 'Gerekmez', false]];
const gondermeSecimi = (h: GondermeHali): string => GONDERME_SECIMI.find(([, , d]) => d === h)?.[0] ?? 'tur';
function GondermeTablosu({ turler, gonderme, kilitli: kapali, degistir }: {
  turler: readonly Tur[]; gonderme: GondermeIsaretleri; kilitli: boolean; degistir: (t: Tur, m: (typeof GONDERME_MADDELERI)[number], d: GondermeHali) => void;
}) {
  if (turler.length === 0) return null;
  return (
    <details className="tc-hs-gonderme">
      <summary><Simge ad="upload" boyut="k" />Gönderirken (eksik bilgi, {String(GONDERME_MADDELERI.length)} madde)</summary>
      <p className="tc-hs-not">Gerekli madde eksikse iş Üretim kuralları&apos;ndaki &quot;Gönderirken&quot; satırına göre uyarır, gerekçe ister ya da durur. Gerekmez madde eksik sayılmaz. İş türünün kuralı: adım ve iş emri bilgisi her işte, teknik resim talaşlıda, plan muayenede, liste depo, montaj ve boyada, seri şablonu markalamada.</p>
      <div className="tc-tablo-kap tc-hs-kaydir" data-kaydir="" role="region" aria-label="Gönderirken tablosu" tabIndex={0}>
        <table className="tc-hs-tablo">
          <thead><tr><th scope="col" className="tc-hs-tur">Operasyon türü</th>{GONDERME_MADDELERI.map((m) => <th scope="col" key={m}>{GONDERME_MADDE_ADI[m]}</th>)}</tr></thead>
          <tbody>
            {turler.map((t) => (
              <tr key={turAnahtari(t)}>
                <th scope="row" className="tc-hs-tur"><span className="tc-hs-tur-ad">{t.ad}</span></th>
                {GONDERME_MADDELERI.map((m) => {
                  const h = gondermeHali(m, t, gonderme);
                  return (
                    <td key={m} data-degisti={h !== gondermeIlkHali(m, t) ? '' : undefined}>
                      <select className="tc-hs-secim" aria-label={`${t.ad}: Gönderirken ${GONDERME_MADDE_ADI[m]}`} value={gondermeSecimi(h)} disabled={kapali}
                        onChange={(o) => { degistir(t, m, GONDERME_SECIMI.find(([k]) => k === o.target.value)?.[2] ?? null); }}>
                        {GONDERME_SECIMI.map(([k, ad]) => <option key={k} value={k}>{ad}</option>)}
                      </select>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <TabloYanCubuk />
      </div>
    </details>
  );
}
