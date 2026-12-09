import type { KullanimYeri, OrtakAlternatifKarti, SetNiteligiYazimi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { IsaretKutusu, Secim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KatalogKarti } from '../tipler.ts';
import { CipAlani, KipSecici } from '../alternatifler/set-parcalari.tsx';
import { TUR_ADI, YERLER, YER_ADI } from '../alternatifler/tablo.ts';
import { useOrtakKartKaydet } from '../alternatifler/veri.ts';
import { YENI_KOK } from '../sekmeler.ts';
import { kopyaTaslagi, type Acilis } from './acilis.ts';
import {
  ADIM_ALANLARI, ALTERNATIF, AlanSatiri, OLCU_ADLARI, OlcuSatiri, alternatifNitelikleri, alternatifSatirlari, nitelikKipleri, useAlternatif,
  type AlternatifBag,
} from './alternatif.tsx';
import { BOS_KOSUL, KosullarBolumu, kosulDurumu, kosulOzeti, kosulYazimi } from './kosullar.tsx';
import type { Taslak } from './durum.ts';
import { aileler, formlar } from './turler.ts';
import { Kutu, MetinAlani, Yardim } from './parcalar.tsx';

// 4280 D6b: ortak alternatif kartı (4089 a) alternatifle aynı sihirbazda açılır. Ana kart yoktur: Aynı her bağlı malzemenin kendi değeri,
// Pay her malzemenin kendi ölçüsüne; Aralık mutlaktır. Aile ve form yalnız seçenek listelerini daraltır, kayda yazılmaz. Kayıt mevcut
// ortak kart ucuna gider; bağlı malzemelerin alternatif kartları sunucuda aynı işlemde yeniden yazılır.
// İşlev: sekmeler.ts ile döngülü ithalde sabit yüklenirken YENI_KOK henüz tanımsızdır.
export const ortakListesi = (): string => `${YENI_KOK}/alternatifler?gorunum=ortak`;
export const ORTAK_YARDIM = [
  'Ortak kart hammadde içindir; aile ve form yalnız seçenek listelerini daraltır.',
  'Kalite ve kimyasal standart: her malzemenin kendisi mi (Aynı), şunlardan biri mi, serbest mi?',
  'Form, ölçü ve tolerans: Pay her malzemenin kendi ölçüsüne eklenir; Aralık her malzemede aynıdır.',
  'Kondisyon, ısıl işlem, mekanik standart, iç yapı ve yüzey.',
  'Hangi sertifikayla gelmesi gerektiği.',
  'Ortak kartın türü, nerede önerileceği ve hangi koşulda geçerli olduğu; koşul bağlı her malzemeye aynen geçer.',
  'Ortak kartta kabul edilenler ve bağlı malzemeler.',
];

// Seçenek listeleri için örnek kart: bağlı ilk malzeme, yoksa katalogdaki ilk hammadde. Kartın kendi değerleri ortak karta yazılmaz.
function ornekTaslak(b: KuralBaglami, kartlar: readonly KatalogKarti[], no: number | undefined): Taslak {
  const k = kartlar.find((x) => x.no === no) ?? kartlar.find((x) => x.kayit.tur === 'hammadde' && typeof x.kayit.fam === 'string');
  if (k) return kopyaTaslagi(k, b).taslak;
  const d = K.newDraft(b);
  d.tur = 'hammadde';
  return d;
}

// Ölçüler: form "Bunlardan biri" ise o formların ölçüleri, değilse seçilen formun ölçüleri; ayrıca kayıtlı (Serbest olmayan) her ölçü,
// form listesi daraltılsa da düşmesin diye.
export function ortakOlculeri(d: Taslak, bag: AlternatifBag): [string, string, string][] {
  const f = bag.kipler['form'];
  const l = f?.kip === 'biri' && f.degerler.length > 0 ? f.degerler : d.form ? [d.form] : [];
  const tum = Object.values(formlar()).flatMap((x) => x?.dims ?? []);
  const kayitli = Object.entries(bag.kipler).filter(([a, x]) => a.startsWith('olcu.') && x.kip !== 'serbest').map(([a]) => a.slice(5));
  const m = new Map<string, [string, string, string]>();
  const ekle = ([k, ad, u]: readonly [string, string, string?]) => { if (OLCU_ADLARI.has(k) && !m.has(k)) m.set(k, [k, ad, u || 'mm']); };
  for (const x of l) for (const t of formlar()[x]?.dims ?? []) ekle(t);
  for (const k of kayitli) { const t = tum.find(([a]) => a === k); if (t) ekle(t); }
  return [...m.values()];
}

export function ortakTaslagi(b: KuralBaglami, kartlar: readonly KatalogKarti[], kayit: OrtakAlternatifKarti | null): Acilis {
  const d = ornekTaslak(b, kartlar, kayit?.bagli[0]?.anaNo);
  const formlarda = kayit?.nitelikler.find((n) => n.nitelik === 'form')?.degerler ?? [];
  if (formlarda.length > 0 && formlarda[0] !== undefined) d.form = formlarda[0];
  const olculer = kayit?.nitelikler.filter((n) => OLCU_ADLARI.has(n.nitelik)).map((n) => n.nitelik) ?? [];
  const { kipler, korunan } = nitelikKipleri(kayit?.nitelikler ?? [], olculer);
  d[ALTERNATIF] = {
    anaKimlik: '', anaKod: '', anaNo: 0, ad: kayit?.ad ?? '', tur: kayit?.tur ?? 'tam', yerler: [...(kayit?.kullanimYerleri ?? YERLER)], kipler, korunan,
    notu: kayit?.notu ?? null, kosul: kayit ? kosulDurumu(kayit.kosul) : BOS_KOSUL,
    ortak: { ...(kayit ? { id: kayit.id, surum: kayit.surum } : {}), bagli: (kayit?.bagli ?? []).map((x) => ({ setId: x.setId, kod: x.kod, uyanSayisi: x.uyanSayisi })) },
  } satisfies AlternatifBag;
  return { taslak: d, adim: kayit ? ORTAK_YARDIM.length - 1 : 1, ileti: null };
}

// Yazılan nitelikler: ekranda olmayan ölçü (form listesi değişti) yazılmaz.
export function ortakNitelikleri(d: Taslak, bag: AlternatifBag): SetNiteligiYazimi[] {
  const olcu = new Set(ortakOlculeri(d, bag).map(([k]) => k));
  return alternatifNitelikleri(bag).filter((n) => !OLCU_ADLARI.has(n.nitelik) || olcu.has(n.nitelik));
}

function AileSecimi() {
  const { taslak: d, b, degistir } = useAlternatif();
  const ailelerListesi = Object.entries(aileler(b)).filter((x): x is [string, NonNullable<(typeof x)[1]>] => x[1] !== undefined);
  const f = d.fam ? aileler(b)[d.fam] : undefined;
  return (
    <Kutu baslik="Tür ve aile">
      <p>Hammadde</p>
      <div className="tc-kalt-bagla">
        <Secim etiket="Aile" value={d.fam ?? ''} bosSecenek="Seçin" secenekler={ailelerListesi.map(([k, a]) => ({ deger: k, baslik: a.ad }))}
          onChange={(e) => { degistir((t) => { t.fam = e.target.value || null; t.cls = null; t.form = null; }); }} />
        <Secim etiket="Sınıf" value={d.cls ?? ''} bosSecenek="Hepsi" disabled={!f}
          secenekler={Object.entries(f?.classes ?? {}).filter((x) => x[1] !== undefined).map(([k, c]) => ({ deger: k, baslik: c!.ad }))}
          onChange={(e) => { degistir((t) => { t.cls = e.target.value || null; }); }} />
        <Secim etiket="Form" value={d.form ?? ''} bosSecenek="Seçin" disabled={!f}
          secenekler={(f?.forms ?? []).map((x) => ({ deger: x, baslik: formlar()[x]?.ad ?? x }))}
          onChange={(e) => { degistir((t) => { t.form = e.target.value || null; }); }} />
      </div>
      <Yardim>Aile, sınıf ve form yalnız sonraki adımlardaki seçenekleri daraltır; ortak kart her bağlı malzemede o malzemenin kendi ailesiyle çalışır.</Yardim>
    </Kutu>
  );
}

function TurAdimi() {
  const { bag, yaz, kartlar, bildir } = useAlternatif();
  const yer = (y: KullanimYeri) => { yaz({ yerler: bag.yerler.includes(y) ? bag.yerler.filter((x) => x !== y) : [...bag.yerler, y] }); };
  return (
    <>
      <div className="tc-kalt-nit">
        <div className="tc-kalt-nit-bas"><b>Tür</b><span className="tc-alt-soluk">Şartlı muadil bir değer işaretliyse o malzemede kart Şartlı kaydedilir.</span></div>
        <KipSecici ad="Tür" kipler={(['tam', 'ust', 'sartli'] as const).map((t) => ({ kip: t, ad: TUR_ADI[t] }))} deger={bag.tur} degistir={(t) => { yaz({ tur: t }); }} />
      </div>
      <CipAlani baslik="Nerede önerilsin" degerler={[...YERLER]} secili={bag.yerler} ad={(x) => YER_ADI[x as KullanimYeri]} degistir={(x) => { yer(x as KullanimYeri); }} />
      <KosullarBolumu kartlar={kartlar} deger={bag.kosul ?? BOS_KOSUL} degistir={(k) => { yaz({ kosul: k }); }} set={null} bildir={bildir} onaysiz />
      <Yardim>Müşteri onayı şartı ortak kartta olmaz; gerekiyorsa malzemenin kendi alternatif kartına girilir.</Yardim>
    </>
  );
}

function OzetAdimi() {
  const { taslak: d, b, kartlar, bag, yaz } = useAlternatif();
  const olcu = new Set(ortakOlculeri(d, bag).map(([, ad]) => ad));
  const olcuAdlari = new Set(Object.values(formlar()).flatMap((f) => (f?.dims ?? []).map(([, ad]) => ad)));
  // Ana sütun yok: ekranda olmayan ölçüler de satır olarak çıkmaz.
  const satirlar = alternatifSatirlari(d, b, bag, kartlar).filter((s) => !olcuAdlari.has(s.ad) || olcu.has(s.ad));
  const bagli = bag.ortak?.bagli ?? [];
  return (
    <>
      <MetinAlani etiket="Ortak kartın adı" deger={bag.ad} ipucu="ör. Paslanmaz mil, üst kalite" yaz={(v) => { yaz({ ad: String(v) }); }} genis />
      <Kutu baslik="Ortak kartta kabul edilen">
        <div className="tc-my-tablo">
          <table>
            <thead><tr><th scope="col">Alan</th><th scope="col">Ortak kartta</th></tr></thead>
            <tbody>
              {satirlar.map((s) => (
                <tr key={s.ad}><td>{s.ad}</td><td>{s.alt === 'Serbest' ? <span className="tc-alt-soluk">Serbest</span> : <b>{s.alt === 'Aynı' ? 'Aynı (malzemenin kendisi)' : s.alt}</b>}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="tc-alt-soluk">{`${TUR_ADI[bag.tur]} · ${bag.yerler.map((y) => YER_ADI[y]).join(', ') || 'hiçbir yerde'}`}</p>
        <p className="tc-alt-soluk" data-alan="kosul-ozeti">{`Koşul: ${kosulOzeti(bag.kosul ?? BOS_KOSUL).join(' · ') || 'her yerde geçerli'}`}</p>
      </Kutu>
      <MetinAlani etiket="Not" deger={bag.notu ?? ''} yaz={(v) => { const n = String(v ?? '').trim(); yaz({ notu: n === '' ? null : n }); }} genis enCok={300} />
      <section className="tc-alt-bolum" aria-label="Bağlı malzemeler">
        <h4 className="tc-alt-alt-baslik">{`Bağlı malzemeler (${String(bagli.length)})`}</h4>
        {bagli.length === 0
          ? <p className="tc-alt-soluk">Kaydettikten sonra Ortak kartlar listesinden Bağla ile malzemelere bağlayın.</p>
          : (
            <>
              <ul className="tc-kalt-liste">
                {bagli.map((x) => (
                  <li key={x.setId} className="tc-kalt-satir"><span className="mono">{x.kod ?? `#${String(x.setId)}`}</span><span className="tc-kalt-ad-metin">{`${String(x.uyanSayisi)} kart uyuyor`}</span></li>
                ))}
              </ul>
              <p className="tc-alt-soluk">{`Kaydedince bağlı ${String(bagli.length)} malzemenin alternatif kartı aynı anda değişir.`}</p>
            </>
          )}
        {bag.ortak?.genisSor && (
          <IsaretKutusu etiket="Bu kadar geniş olduğunu biliyorum" checked={bag.genisOnay ?? false} onChange={(e) => { yaz({ genisOnay: e.target.checked }); }} />
        )}
      </section>
    </>
  );
}

export function OrtakAdimi() {
  const { taslak: d, adim, bag } = useAlternatif();
  const alanlar = (ADIM_ALANLARI[adim] ?? []).map((x) => <AlanSatiri key={x.alan} {...x} />);
  switch (adim) {
    case 0: return <AileSecimi />;
    case 2: return (
      <>
        {alanlar.slice(0, 1)}
        {ortakOlculeri(d, bag).map(([k, ad, u]) => <OlcuSatiri key={k} alan={k} ad={ad} birim={u} />)}
        {alanlar.slice(1)}
      </>
    );
    case 1: case 3: case 4: return <>{alanlar}</>;
    case 5: return <TurAdimi />;
    default: return <OzetAdimi />;
  }
}

// Kayıt ortak kart ucuna; düzenlemede kimlik ve okunan sürümle (başkası değiştirdiyse 409). Bağlı bir malzemede eşik üstü kart uyarsa sunucu
// genisOnay ister: işaret kutusu Özet'te açılır, kullanıcı işaretleyip yeniden kaydeder.
export function useOrtakKaydet(bildir: (m: string, ton?: 'tamam' | 'bilgi' | 'hata') => void, don: () => void, genisSor: () => void) {
  const kaydet = useOrtakKartKaydet();
  return {
    suruyor: kaydet.isPending,
    calistir: (d: Taslak, bag: AlternatifBag) => {
      kaydet.mutate({
        ...(bag.ortak?.id !== undefined && bag.ortak.surum !== undefined ? { id: bag.ortak.id, surum: bag.ortak.surum } : {}),
        ad: bag.ad.trim(), tur: bag.tur, kullanimYerleri: bag.yerler, notu: bag.notu ?? null, nitelikler: ortakNitelikleri(d, bag), genisOnay: bag.genisOnay ?? false,
        kosul: { ...kosulYazimi(bag.kosul ?? BOS_KOSUL), onayGerekir: false },
      }, {
        onSuccess: (c) => { bildir(c.bagli.length > 0 ? `Ortak kart kaydedildi · ${String(c.bagli.length)} malzemede güncellendi` : 'Ortak kart kaydedildi', 'tamam'); don(); },
        onError: (e) => {
          if (e instanceof ApiHatasi && e.govde.alan === 'genisOnay') genisSor();
          bildir(hataIletisi(e, 'Ortak kart kaydedilemedi'), 'hata');
        },
      });
    },
  };
}

