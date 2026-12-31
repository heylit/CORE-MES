import { useRef, useState, type ReactNode } from 'react';
import {
  CokSatir, Dugme, FormBolmesi, FormKarti, FormPenceresi, Girdi, IsaretKutusu, Secim, useBildirim, type FormOzetSatiri, type Secenek,
} from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { adSoyad, tarih } from '../bicim.ts';
import { ikSabitleri, MOTOR_HAZIRLANIYOR, type IkSabitleri } from '../motor.ts';
import { useTekrarsizYaz } from '../ortak/tekrarsiz-yaz.ts';
import type { Kayit, Personel, Pozisyon } from '../tipler.ts';
import { CEVAPSIZ_ILETISI, useFormKaydi, useIkKomutu, type IkDeposu } from '../veri.ts';
import { varsayilanDeger, type FormAlani } from './alanlar.ts';
import { adayAdi, puanMetni, puanOrtalamasi, satirlar as satirlaraBol, sayi, sorulariEkle, surecteMi } from './kurallar.ts';
import { aktifMi, bugun, ilanKanallari, mulakatKriterleri, performansKriterleri, secenek, setler, siraliPersonel, type FormBaglami } from './parcalar.tsx';

type Degerler = Record<string, unknown>;

// Bir form alanı: türüne göre ortak alan parçası. Değer kaydın kendi biçimindedir (sayı alanı boşsa '').
function AlanGirdisi({ f, deger, degistir, hata, b, sabitler, degerler, hepsiDegistir }: {
  f: FormAlani; deger: unknown; degistir: (v: unknown) => void; hata: string | undefined; b: FormBaglami; sabitler: IkSabitleri | null;
  degerler: Degerler; hepsiDegistir: (y: Degerler) => void;
}) {
  const metin = deger === undefined || deger === null ? '' : String(deger);
  const ortak = { etiket: f.l, ipucu: f.ipucu, hata, required: f.zorunlu, name: f.k };
  const gun = bugun();
  const personeller = siraliPersonel(b.depo.tur('emp'));
  // Listeden düşen kayıt seçiliyse kutuda boş görünmez.
  const duran = (s: Secenek[], ad: string): Secenek[] => (metin === '' || s.some((x) => x.deger === metin) ? s : [...s, { deger: metin, baslik: `Listede olmayan ${ad}` }]);
  const sec = (s: Secenek[], bos = 'Seçiniz') => <Secim {...ortak} value={metin} secenekler={s} bosSecenek={bos} onChange={(o) => { degistir(o.target.value); }} />;
  switch (f.tur) {
    case 'cok':
      return <CokSatir {...ortak} value={metin} onChange={(o) => { degistir(o.target.value); }} />;
    case 'tarih':
      return <Girdi {...ortak} type="date" value={metin} onChange={(o) => { degistir(o.target.value); }} />;
    case 'saat':
      return <Girdi {...ortak} type="time" value={metin} onChange={(o) => { degistir(o.target.value); }} />;
    case 'sayi':
    case 'para':
      return (
        <Girdi
          {...ortak} type="number" inputMode="decimal" step={f.tur === 'para' ? '0.01' : 'any'} min={f.tur === 'para' ? 0 : undefined} value={metin}
          onChange={(o) => { degistir(o.target.value === '' ? '' : sayi(o.target.value)); }}
        />
      );
    case 'eposta':
      return <Girdi {...ortak} type="email" value={metin} onChange={(o) => { degistir(o.target.value.trim()); }} />;
    case 'tel':
      return <Girdi {...ortak} type="tel" value={metin} onChange={(o) => { degistir(o.target.value); }} />;
    case 'isaret':
      return <IsaretKutusu etiket={f.l} name={f.k} checked={Boolean(deger)} onChange={(o) => { degistir(o.target.checked); }} />;
    case 'secim': {
      const kaynak = f.secenekler ?? [];
      const liste = typeof kaynak === 'function' ? (sabitler ? kaynak(sabitler) : null) : kaynak;
      if (!liste) return <Girdi {...ortak} value={metin} onChange={(o) => { degistir(o.target.value); }} ipucu={MOTOR_HAZIRLANIYOR} />;
      const s = liste.map(secenek);
      if (metin && !liste.includes(metin)) s.push(secenek(metin));
      return sec(s);
    }
    case 'personel':
      return sec(duran(personeller.filter((p) => aktifMi(p, gun) || p.id === metin).map((p) => ({ deger: p.id, baslik: adSoyad(p) + (p.pozisyon ? ` – ${p.pozisyon}` : '') })), 'çalışan'));
    case 'departman':
      return sec(duran(b.depo.tur('dept').map((d) => ({ deger: d.id, baslik: d.ad ?? '' })), 'departman'));
    case 'pozisyon':
      return sec(duran(b.depo.tur('job').map((j) => ({ deger: j.id, baslik: (j.baslik ?? '') + (j.durum !== 'Açık' ? ` (${j.durum ?? 'Taslak'})` : '') })), 'pozisyon'));
    case 'aday':
      return sec(duran(b.depo.tur('cand').filter((a) => surecteMi(a) || a.id === metin).sort((x, y) => adayAdi(x).localeCompare(adayAdi(y), 'tr'))
        .map((a) => { const j = b.depo.al(a.jobId ?? '') as Pozisyon | undefined; return { deger: a.id, baslik: adayAdi(a) + (j ? ` – ${j.baslik ?? ''}` : '') }; }), 'aday'));
    case 'kanal': {
      const l = [...new Set([...ilanKanallari(b.depo, b.motor).map((k) => k.ad), 'Referans', 'Üniversite', 'Diğer'])];
      if (metin && !l.includes(metin)) l.push(metin);
      return sec(l.map(secenek));
    }
    case 'ismerkezi': {
      const s = b.depo.ben.secenekler.isMerkezleri.map((m) => ({ deger: String(m.id), baslik: m.ad + (m.kod ? ` (${m.kod})` : '') }));
      if (metin && !s.some((x) => x.deger === metin)) s.push({ deger: metin, baslik: `İş merkezi ${metin}` });
      return (
        <Secim
          {...ortak} value={metin} secenekler={s} bosSecenek={s.length === 1 ? undefined : 'Seçin'}
          onChange={(o) => { degistir(o.target.value === '' ? '' : Number(o.target.value)); }}
        />
      );
    }
    case 'personeller': {
      const secili = new Set(Array.isArray(deger) ? (deger as string[]) : []);
      const departman = (id: string | undefined) => { const ad = b.depo.tur('dept').find((d) => d.id === id)?.ad; return ad ? ` (${ad})` : ''; };
      const listede = personeller.filter((p) => aktifMi(p, gun) || secili.has(p.id)).map((p) => ({ id: p.id, ad: `${adSoyad(p)}${departman(p.departmanId)}` }));
      // Silinen çalışan da durur: kutuya basılınca sessizce düşmesin.
      const l = [...listede, ...[...secili].filter((id) => !listede.some((p) => p.id === id)).map((id) => ({ id, ad: 'Listede olmayan çalışan' }))];
      return (
        <fieldset className="tc-ika-coklu">
          <legend>{f.l}</legend>
          {l.length === 0 ? <p className="tc-ika-soluk">Önce personel ekleyin.</p> : l.map((p) => (
            <IsaretKutusu
              key={p.id} etiket={p.ad} checked={secili.has(p.id)}
              onChange={(o) => { const y = new Set(secili); if (o.target.checked) y.add(p.id); else y.delete(p.id); degistir(l.filter((x) => y.has(x.id)).map((x) => x.id)); }}
            />
          ))}
        </fieldset>
      );
    }
    case 'puanlar': {
      const kriterler = f.kriter === 'mulakat' ? mulakatKriterleri(b.depo, b.motor) : performansKriterleri(b.depo, b.motor);
      const p = (deger && typeof deger === 'object' ? deger : {}) as Record<string, number>;
      return (
        <fieldset className="tc-ika-puanlar">
          <legend>{f.l}</legend>
          {kriterler.length === 0 && <p className="tc-ika-soluk">Kriter tanımlı değil (Ayarlar).</p>}
          {kriterler.map((k) => (
            <div key={k} className="tc-ika-puan-satir" role="radiogroup" aria-label={k}>
              <span>{k}</span>
              <span className="tc-ika-puan-secim">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n}>
                    <input type="radio" name={`${f.k}-${k}`} value={n} checked={sayi(p[k]) === n} onChange={() => { degistir({ ...p, [k]: n }); }} />
                    <span>{n}</span>
                  </label>
                ))}
              </span>
            </div>
          ))}
        </fieldset>
      );
    }
    case 'soruSeti':
      return <SoruSetiEkle depo={b.depo} ekle={(s) => { hepsiDegistir({ mulakatSorulari: sorulariEkle(String(degerler['mulakatSorulari'] ?? ''), s) }); }} />;
    case 'metin': case undefined:
    default:
      return <Girdi {...ortak} value={metin} onChange={(o) => { degistir(o.target.value); }} />;
  }
}

function SoruSetiEkle({ depo, ekle }: { depo: IkDeposu; ekle: (s: ReturnType<typeof setler>[number]) => void }) {
  const [secili, seciliYaz] = useState('');
  const l = setler(depo);
  return (
    <div className="tc-ika-satir tc-ika-soru-ekle">
      <Secim
        etiket="Soru bankasından ekle" value={secili} bosSecenek="Soru seti seçin" onChange={(o) => { seciliYaz(o.target.value); }}
        secenekler={l.map((s) => ({ deger: s.id, baslik: `${s.ad} (${satirlaraBol(s.sorular).length} soru)` }))}
      />
      <Dugme simge="plus" disabled={!secili} onClick={() => { const s = l.find((x) => x.id === secili); if (s) ekle(s); }}>Sorulara ekle</Dugme>
    </div>
  );
}

// Formun kartları ve özeti; kartlarda olmayan alan kendi bölümünün kapalı bölmesinde durur, hiçbiri düşmez.
export interface FormDuzeni {
  simge: SimgeAdi;
  kartlar: readonly { simge: SimgeAdi; baslik: string; alanlar: readonly string[] }[];
  // Bölümün bir kısmı karttaysa kalanının adı.
  bolmeAdi?: Readonly<Record<string, string>>;
  ucte?: readonly string[];
  ozet: readonly string[];
  sonuc: (metin: (k: string) => string | null) => string;
}

export interface KayitFormuOzellikleri<K extends Kayit> {
  b: FormBaglami;
  baslik: string;
  alanlar: readonly FormAlani[];
  // Yoksa form kısa ve tek konuludur: alanlar kart ve özet olmadan alt alta durur (özetli düzen onu uzatır).
  duzen: FormDuzeni | undefined;
  kayit: K | null;
  tur: K['kind'];
  yeni: (kimlik: string) => K;
  onDolu?: Partial<K>;
  giris?: ReactNode;
  kaydetMetni?: string;
  // Kayıttan önce son düzen (görüşme değerlendirmesi, ret, ilan kodu).
  once?: (k: K) => K;
  reddedildi?: (h: ApiHatasi) => void;
  sonra?: (k: K) => Promise<void> | void;
  // Cevap gelmeden kapatılınca denetlenecek bağlı kayıt.
  yazildiysa?: string;
  bildirim?: string;
  kapat: () => void;
}

const kisaAd = (f: FormAlani): string => f.l.replace(/ \(.*\)$/, '');
const bosMu = (v: unknown): boolean => v === '' || v === undefined || v === null || v === false || (typeof v === 'object' && Object.keys(v).length === 0);
const sirali = (v: unknown): string => (bosMu(v) ? '' : Array.isArray(v) ? JSON.stringify([...(v as unknown[])].sort()) : typeof v === 'object' ? JSON.stringify(Object.entries(v as object).sort(([a], [b]) => a.localeCompare(b))) : String(v));
// Telefonda da yan yana duran kısa alanlar.
const YARIM: ReadonlySet<string> = new Set(['ad', 'soyad', 'saat', 'sure', 'maliyet', 'ucretMin', 'ucretMax', 'tecrubeYil', 'il']);
// Kişi adı soyadın yanında durur; tek başına ad (eğitim adı) uzun olabilir.
const yarimMi = (f: FormAlani, alanlar: readonly FormAlani[]): boolean => YARIM.has(f.k) && (f.k !== 'ad' || alanlar.some((x) => x.k === 'soyad'));
const TAM_SATIR: ReadonlySet<FormAlani['tur']> = new Set(['isaret', 'personeller', 'puanlar', 'soruSeti']);
const GOSTERILEN = 3;

// Özet satırının değeri; listeden düşen kayıt gittiği için boş görünmez. Tutar özete yazılmaz.
function alanOzeti(f: FormAlani, v: unknown, b: FormBaglami): string | null {
  if (f.tur === 'isaret') return v === true ? 'onaylı' : 'onay yok';
  if (bosMu(v)) return null;
  switch (f.tur) {
    case 'tarih': return tarih(v);
    case 'personel': return adSoyadi(b.depo.tur('emp').find((p) => p.id === v));
    case 'departman': return b.depo.tur('dept').find((x) => x.id === v)?.ad ?? LISTEDE_YOK;
    case 'pozisyon': return b.depo.tur('job').find((x) => x.id === v)?.baslik ?? LISTEDE_YOK;
    case 'aday': { const a = b.depo.tur('cand').find((x) => x.id === v); return a ? adayAdi(a) : LISTEDE_YOK; }
    case 'ismerkezi': return b.depo.ben.secenekler.isMerkezleri.find((m) => m.id === v)?.ad ?? LISTEDE_YOK;
    case 'personeller': return `${String((v as unknown[]).length)} kişi`;
    case 'puanlar': { const ort = puanOrtalamasi(v as Record<string, unknown>); return ort === null ? null : `${puanMetni(ort)} / 5`; }
    case 'metin': case 'saat': case 'sayi': case 'secim': case 'cok': case 'eposta': case 'tel': case 'kanal': case 'para': case 'soruSeti': case undefined: default: return String(v);
  }
}
const LISTEDE_YOK = 'listede yok';
const adSoyadi = (p: Personel | undefined): string => (p ? adSoyad(p) : LISTEDE_YOK);

// Kayıt formu ortak özetli düzende (5502): alanlar bugünkü şemadandır. Yazma ucu ve yetki denetimi sunucudadır.
export function KayitFormu<K extends Kayit>(z: KayitFormuOzellikleri<K>) {
  const sabitler = ikSabitleri();
  const komut = useIkKomutu();
  const { kimlik, yaz: yeniYaz } = useTekrarsizYaz<K>(z.tur);
  const { bildir } = useBildirim();
  const { kayit, yeni, al } = useFormKaydi(z.kayit, z.b.depo);
  const [gun] = useState(bugun);
  const [onDolu] = useState(() => (z.onDolu ?? {}) as Degerler);
  const [acikBolmeler, acikBolmelerYaz] = useState<readonly string[]>([]);
  // Cevabı gelmeyen ilk basış yazılmış olabilir; form kapatılırsa söylenir.
  const yazilmisOlabilir = useRef(false);
  const alanlar = z.alanlar.filter((f) => f.tur !== 'soruSeti');
  const degerleri = (k: K | null): Degerler => {
    const kaynak = (k ?? {}) as Degerler;
    return Object.fromEntries(alanlar.map((f) => [f.k, kaynak[f.k] ?? onDolu[f.k] ?? (k ? (f.tur === 'personeller' ? [] : '') : varsayilanDeger(f, gun))]));
  };
  const ilk = degerleri(kayit);
  const kayitKur = (d: Degerler): K => {
    const k = { ...(kayit ?? { ...z.yeni(kimlik), ...onDolu }), ...d } as Degerler;
    for (const [a, v] of Object.entries(d)) if (v === '') delete k[a];
    return (z.once ? z.once(k as K) : k) as K;
  };
  const form = useForm<Degerler, K>({
    ilk,
    hataIletisi: 'Kaydedilemedi.',
    alanEsle: (alan) => alan.replace(/^govde\./, ''),
    dogrula: (d) => Object.fromEntries(alanlar.filter((f) => f.zorunlu && bosMu(d[f.k])).map((f) => [f.k, `${f.l} gerekli.`])),
    kaydet: async (d) => {
      const k = kayitKur(d);
      try {
        if (kayit) await komut.kaydet(k, { uyariFormda: true });
        else await yeniYaz(k, (duran) => alanlar.every((f) => sirali((duran as Degerler)[f.k]) === sirali((k as Degerler)[f.k])));
      } catch (h) {
        if (h instanceof ApiHatasi) {
          if (h.sunucuIletisi === CEVAPSIZ_ILETISI) yazilmisOlabilir.current = true;
          z.reddedildi?.(h);
        }
        throw h;
      }
      return k;
    },
    basarili: (k) => {
      bildir('tamam', z.bildirim ?? (kayit ? 'Değişiklikler kaydedildi.' : 'Kaydedildi.'));
      z.kapat();
      void Promise.resolve(z.sonra?.(k)).catch(() => { bildir('hata', 'Bağlı kayıtlar güncellenemedi; sayfayı yenileyip kontrol edin.'); });
    },
  });
  const d = form.degerler;
  const kapat = () => {
    if (yazilmisOlabilir.current) bildir('bilgi', `Kayıt yazılmış olabilir; listeden bakın.${z.yazildiysa ? ` ${z.yazildiysa}` : ''}`);
    z.kapat();
  };

  const pencere = {
    acik: true, kapat, form, baslik: z.baslik, kirli: JSON.stringify(d) !== JSON.stringify(ilk), kaydetMetni: z.kaydetMetni ?? 'Kaydet',
    ...(yeni ? { yenile: () => { al(yeni); form.sifirla(degerleri(yeni)); } } : {}),
  };
  const girdi = (f: FormAlani) => (
    <AlanGirdisi
      f={f} deger={d[f.k]} degistir={(v) => { form.degistir({ [f.k]: v }); }} hata={form.hata(f.k)} b={z.b}
      sabitler={sabitler} degerler={d} hepsiDegistir={(y) => { form.degistir(y); }}
    />
  );
  const duzen = z.duzen;
  if (duzen === undefined) {
    return (
      <FormPenceresi {...pencere}>
        {z.giris}
        <div className="tc-ika-alanlar">
          {z.alanlar.map((f) => <div key={f.k} className={TAM_SATIR.has(f.tur) ? 'tc-ika-genis' : undefined}>{girdi(f)}</div>)}
        </div>
      </FormPenceresi>
    );
  }
  const kartta = new Set(duzen.kartlar.flatMap((x) => x.alanlar));
  const kartlar = duzen.kartlar.map((x) => ({ ...x, liste: x.alanlar.flatMap((k) => z.alanlar.filter((f) => f.k === k)) })).filter((x) => x.liste.length > 0);
  const bolmeler = [...new Set(z.alanlar.filter((f) => !kartta.has(f.k)).map((f) => f.bolum ?? ''))];
  const izgara = (liste: readonly FormAlani[]) => (
    <div className="tc-ozf-alanlar">
      {liste.map((f) => (
        <div key={f.k} data-git={f.k} {...(f.genis === true || f.tur === 'cok' ? { 'data-tam': '' } : { ...(duzen.ucte?.includes(f.k) ? { 'data-ucte': '' } : {}), ...(yarimMi(f, alanlar) ? { 'data-yarim': '' } : {}) })}>
          {girdi(f)}
        </div>
      ))}
    </div>
  );
  const bolmeOzeti = (liste: readonly FormAlani[]): { ozet: string; dolu: boolean } => {
    const dolu = liste.filter((f) => !bosMu(d[f.k]) && d[f.k] !== varsayilanDeger(f, gun)).map(kisaAd);
    if (dolu.length === 0) return { ozet: 'isteğe bağlı', dolu: false };
    return { ozet: `${dolu.slice(0, GOSTERILEN).join(', ')}${dolu.length > GOSTERILEN ? ` ve ${String(dolu.length - GOSTERILEN)} alan daha` : ''}`, dolu: true };
  };
  const metin = (k: string): string | null => { const f = alanlar.find((x) => x.k === k); return f ? alanOzeti(f, d[k], z.b) : null; };
  // Kaydı durduran alan özette yoksa satırı eklenir.
  const satirlar: FormOzetSatiri[] = [
    ...duzen.ozet.flatMap((k) => alanlar.filter((f) => f.k === k)), ...alanlar.filter((f) => !duzen.ozet.includes(f.k) && form.hata(f.k) !== undefined),
  ].map((f) => ({
    ad: f.tur === 'isaret' ? 'KVKK' : kisaAd(f), git: f.k, zorunlu: f.zorunlu === true || form.hata(f.k) !== undefined,
    deger: form.hata(f.k) === undefined ? metin(f.k) : null,
    ...(f.tur === 'isaret' && d[f.k] !== true ? { yon: 'ayni' as const } : kayit === null && !bosMu(d[f.k]) && d[f.k] === ilk[f.k] ? { varsayilan: true } : {}),
  }));

  return (
    <FormPenceresi
      {...pencere}
      ozetli={{ simge: duzen.simge, yanda: true, sonuc: duzen.sonuc(metin), satirlar }}
    >
      {z.giris}
      {kartlar.map((x) => <FormKarti key={x.baslik} simge={x.simge} baslik={x.baslik}>{izgara(x.liste)}</FormKarti>)}
      {bolmeler.map((bo) => {
        const liste = z.alanlar.filter((f) => (f.bolum ?? '') === bo && !kartta.has(f.k));
        return (
          <FormBolmesi
            key={bo} baslik={duzen.bolmeAdi?.[bo] ?? bo} {...bolmeOzeti(liste)} acik={acikBolmeler.includes(bo)}
            acikYaz={(x) => { acikBolmelerYaz((o) => (x ? [...o.filter((y) => y !== bo), bo] : o.filter((y) => y !== bo))); }}
          >{izgara(liste)}</FormBolmesi>
        );
      })}
    </FormPenceresi>
  );
}
