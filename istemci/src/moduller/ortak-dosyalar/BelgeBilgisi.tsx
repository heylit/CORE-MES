import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BaglanabilirKayit, BelgeTurleriCevabi, BilgiAlani, BilgiDegeri, BilgiGirdisi, DosyaBilgiGovdesi, OrtakDosya,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { BILGI_METIN_SINIRI } from '#paylasilan/sozlesme/ortak-dosyalar-sabitleri.ts';
import { Dugme, DurumKutusu, Girdi, KayitHatasi, KayitSecici, Pencere, Rozet, Secim, Simge, useBildirim, type SeciliKayit, type Sutun } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useTekGonderim } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4179 a: belge türü ve ayrıntı alanları. Tür seçilince türün alanları açılır; kayıt alanı CORE kaydından seçilir ya da elle yazılır.
// Tanımlar yöneticinin Ayarlar listesidir; sunucu her yazımda türü, zorunlu alanı ve kaydı (kişinin kendi aramasıyla) yeniden denetler.

export const KAYIT_SIMGESI = { malzeme: 'cube', emir: 'clipboard-check', siparis: 'cart', alim: 'truck', talep: 'list', firma: 'building', cizim: 'file' } as const;

export function useBelgeTurleri() {
  return useQuery({ queryKey: anahtarlar.belgeTurleri, queryFn: () => api.get<BelgeTurleriCevabi>('/ortak-dosyalar/belge-turleri'), staleTime: 60_000 });
}

// Formun durumu: alan başına ya elle yazılan metin ya da seçilen kayıt.
export interface BilgiTaslagi { belgeTuruId: number | null; degerler: Readonly<Record<number, { metin: string; kayit: SeciliKayit | null }>> }
export const BOS_TASLAK: BilgiTaslagi = { belgeTuruId: null, degerler: {} };

export function dosyadanTaslak(d: OrtakDosya): BilgiTaslagi {
  const degerler: Record<number, { metin: string; kayit: SeciliKayit | null }> = {};
  for (const b of d.bilgiler) {
    degerler[b.alanId] = b.kayit === null ? { metin: b.metin ?? '', kayit: null } : { metin: '', kayit: { id: /^\d+$/.test(b.kayit.anahtar) ? Number(b.kayit.anahtar) : 0, kod: b.kayit.baslik, ad: b.kayit.aciklama ?? '' } };
  }
  return { belgeTuruId: d.belgeTuru?.id ?? null, degerler };
}

// Kayıttan seçilen değer sunucuya genel aramanın anahtarıyla gider; düzenlemede değişmeyen eski bağ aynı başlıkla yeniden aranır.
// Boş alan gönderilmez; türün sormadığı alan da gönderilmez.
export function taslakGovdesi(t: BilgiTaslagi, tanim: BelgeTurleriCevabi): BilgiGirdisi {
  const tur = tanim.turler.find((x) => x.id === t.belgeTuruId);
  if (tur === undefined) return { belgeTuruId: null, degerler: [] };
  const degerler: BilgiGirdisi['degerler'] = [];
  for (const { alanId } of tur.alanlar) {
    const d = t.degerler[alanId];
    const alan = tanim.alanlar.find((a) => a.id === alanId);
    if (d === undefined || alan === undefined) continue;
    if (d.kayit !== null && alan.kayitTuru !== null) {
      if (d.kayit.id > 0) degerler.push({ alanId, kayit: { anahtar: `${alan.kayitTuru}#${d.kayit.id}`, baslik: d.kayit.kod } });
    } else if (d.metin.trim() !== '') degerler.push({ alanId, metin: d.metin.trim() });
  }
  return { belgeTuruId: tur.id, degerler };
}

export function eksikZorunlu(t: BilgiTaslagi, tanim: BelgeTurleriCevabi): string[] {
  const tur = tanim.turler.find((x) => x.id === t.belgeTuruId);
  if (tur === undefined) return [];
  return tur.alanlar.filter((a) => a.zorunlu).filter((a) => {
    const d = t.degerler[a.alanId];
    return d === undefined || (d.kayit === null && d.metin.trim() === '');
  }).map((a) => tanim.alanlar.find((x) => x.id === a.alanId)?.ad ?? '');
}

function AlanGirdisi({ alan, zorunlu, deger, degistir }: {
  alan: BilgiAlani; zorunlu: boolean; deger: { metin: string; kayit: SeciliKayit | null }; degistir: (d: { metin: string; kayit: SeciliKayit | null }) => void;
}) {
  const etiket = zorunlu ? alan.ad : `${alan.ad} (isteğe bağlı)`;
  const [elle, elleYaz] = useState(alan.tur === 'kayit' && deger.kayit === null && deger.metin !== '');
  if (alan.tur === 'liste') {
    return (
      <Secim
        etiket={etiket} required={zorunlu} value={deger.metin} bosSecenek="Seçiniz"
        secenekler={alan.secenekler.map((s) => ({ deger: s, baslik: s }))} onChange={(o) => degistir({ metin: o.target.value, kayit: null })}
      />
    );
  }
  if (alan.tur === 'kayit' && alan.kayitTuru !== null && !elle) {
    const tur: BaglanabilirKayit = alan.kayitTuru;
    return (
      <div className="tc-alan tc-od-kayit-alani">
        <span className="tc-alan-etiket" aria-hidden="true">{etiket}</span>
        <KayitSecici
          etiket={etiket} simge={KAYIT_SIMGESI[tur]} yol={`/ortak-dosyalar/secim/kayit/${tur}`} bosaltilabilir yerTutucu="Kayıt ara (en az 2 harf)"
          deger={deger.kayit} sec={(k) => degistir({ metin: '', kayit: k === null ? null : { id: k.id, kod: k.kod, ad: k.ad } })}
        />
        <button type="button" className="tc-od-baglanti" onClick={() => { elleYaz(true); degistir({ metin: '', kayit: null }); }}>Kayıt yoksa elle yaz</button>
      </div>
    );
  }
  return (
    <div className="tc-alan tc-od-kayit-alani">
      <Girdi etiket={etiket} required={zorunlu} maxLength={BILGI_METIN_SINIRI} value={deger.metin} onChange={(o) => degistir({ metin: o.target.value, kayit: null })} />
      {alan.tur === 'kayit' && <button type="button" className="tc-od-baglanti" onClick={() => { elleYaz(false); degistir({ metin: '', kayit: null }); }}>Kayıttan seç</button>}
    </div>
  );
}

// Tür seçimi ve türün alanları; kapatılmış tür yalnız zaten o türdeki dosyada listelenir.
export function BilgiFormu({ taslak, degistir, tanim }: { taslak: BilgiTaslagi; degistir: (t: BilgiTaslagi) => void; tanim: BelgeTurleriCevabi }) {
  const tur = tanim.turler.find((x) => x.id === taslak.belgeTuruId);
  const secenekler = tanim.turler.filter((t) => t.etkin || t.id === taslak.belgeTuruId).map((t) => ({ deger: String(t.id), baslik: t.ad }));
  return (
    <div className="tc-od-bilgi-formu">
      <Secim
        etiket="Belge türü" value={taslak.belgeTuruId === null ? '' : String(taslak.belgeTuruId)} bosSecenek="Türsüz" secenekler={secenekler}
        onChange={(o) => degistir({ ...taslak, belgeTuruId: o.target.value === '' ? null : Number(o.target.value) })}
      />
      {tur !== undefined && tur.alanlar.length > 0 && (
        <div className="tc-od-bilgi-alanlari">
          {tur.alanlar.map(({ alanId, zorunlu }) => {
            const alan = tanim.alanlar.find((a) => a.id === alanId);
            if (alan === undefined) return null;
            return (
              <AlanGirdisi
                key={alanId} alan={alan} zorunlu={zorunlu} deger={taslak.degerler[alanId] ?? { metin: '', kayit: null }}
                degistir={(d) => degistir({ ...taslak, degerler: { ...taslak.degerler, [alanId]: d } })}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

// Değerin metni: kayıtta "başlık · açıklama", elle yazılanda metnin kendisi. Tablo süzgeci ve sıralaması bu metinle çalışır.
export const degerMetni = (b: BilgiDegeri | undefined): string =>
  b === undefined ? '' : b.kayit !== null ? [b.kayit.baslik, b.kayit.aciklama].filter(Boolean).join(' · ') : b.metin ?? '';

// Bağlı kayıt dosyayı gören herkese görünür (4179 madde 3 a); bağlantı kaydın sayfasına gider, sayfa kendi yetkisini ister.
export function DegerHucresi({ b }: { b: BilgiDegeri | undefined }): ReactNode {
  if (b === undefined) return '';
  if (b.kayit === null) return b.metin ?? '';
  return (
    <Link className="tc-od-kayit-bag" to={b.kayit.yol} title={degerMetni(b)} onClick={(o) => { o.stopPropagation(); }}>
      <Simge ad={KAYIT_SIMGESI[b.kayit.tur]} boyut="k" /><span>{b.kayit.baslik}</span>
    </Link>
  );
}

// Tabloda Tür sütunu ve her etkin alan için bir sütun; listede boş kalan alan sütunu çizilmez (Görünüm'den de gizlenir).
export function bilgiSutunlari(tanim: BelgeTurleriCevabi | undefined): Sutun<OrtakDosya>[] {
  if (tanim === undefined) return [];
  const bul = (d: OrtakDosya, id: number) => d.bilgiler.find((b) => b.alanId === id);
  return [
    {
      anahtar: 'belge-turu', baslik: 'Tür', bossaGizle: true, kartta: true, kartTamSatir: true,
      hucre: (d) => (d.belgeTuru === null ? '' : <Rozet ton="bilgi" gorunum="cizgi">{d.belgeTuru.ad}</Rozet>), csv: (d) => d.belgeTuru?.ad ?? '',
    },
    ...tanim.alanlar.map((a): Sutun<OrtakDosya> => ({
      anahtar: `alan-${a.id}`, baslik: a.ad, bossaGizle: true, mono: a.tur === 'metin' && a.ad.length <= 12,
      // Boş değer boş metin döner: bossaGizle yalnız boş metni boş sayar.
      hucre: (d) => { const b = bul(d, a.id); return b === undefined ? '' : <DegerHucresi b={b} />; }, csv: (d) => degerMetni(bul(d, a.id)),
    })),
  ];
}

// Dosya panelinde tür ve alanlar; ekleyebilen "Bilgileri düzenle" ile pencereyi açar.
export function BilgiOzeti({ dosya, tanim, duzenleyebilir, duzenle }: { dosya: OrtakDosya; tanim: BelgeTurleriCevabi | undefined; duzenleyebilir: boolean; duzenle: () => void }) {
  const ad = (id: number) => tanim?.alanlar.find((a) => a.id === id)?.ad ?? '';
  return (
    <section className="tc-od-belge-bilgisi" aria-label="Belge bilgileri">
      <div className="tc-od-belge-bas">
        <Simge ad="tag" boyut="k" />
        {dosya.belgeTuru === null ? <span className="tc-od-ipucu">Belge türü verilmedi</span> : <Rozet ton="bilgi" gorunum="cizgi">{dosya.belgeTuru.ad}</Rozet>}
        {duzenleyebilir && <Dugme simge="edit" onClick={duzenle}>Bilgileri düzenle</Dugme>}
      </div>
      {dosya.bilgiler.length > 0 && (
        <dl className="tc-od-bilgi-listesi">
          {dosya.bilgiler.map((b) => <div key={b.alanId}><dt>{ad(b.alanId)}</dt><dd><DegerHucresi b={b} /></dd></div>)}
        </dl>
      )}
    </section>
  );
}

interface BilgiPenceresiOzellikleri { dosya: OrtakDosya; yol: string; kapat: () => void }

export function BilgiPenceresi({ dosya, ...z }: BilgiPenceresiOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(dosya);
  return <BilgiAlanlari key={anahtar} dosya={kayit} yenile={yenile} {...z} />;
}

function BilgiAlanlari({ dosya, yol, kapat, yenile }: BilgiPenceresiOzellikleri & { yenile: (() => void) | undefined }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const q = useBelgeTurleri();
  const [taslak, taslakYaz] = useState<BilgiTaslagi>(() => dosyadanTaslak(dosya));
  const kaydet = useTekGonderim<DosyaBilgiGovdesi, OrtakDosya>({
    mutationFn: (g) => api.post<OrtakDosya>(`${yol}/bilgi`, g),
    onSuccess: async () => { await istemci.invalidateQueries({ queryKey: anahtarlar.kok }); bildir('tamam', 'Belge bilgileri kaydedildi.'); kapat(); },
    onError: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const eksik = q.data === undefined ? [] : eksikZorunlu(taslak, q.data);
  return (
    <Pencere
      acik kapat={kapat} baslik={`Belge bilgileri · ${dosya.ad}`}
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme
            tur="birincil" simge="check" disabled={q.data === undefined || eksik.length > 0} yukleniyor={kaydet.isPending}
            onClick={() => { if (q.data !== undefined) kaydet.mutate({ surum: dosya.surum, bilgi: taslakGovdesi(taslak, q.data) }); }}
          >
            Kaydet
          </Dugme>
        </>
      )}
    >
      <KayitHatasi ileti={kaydet.isError ? hataIletisi(kaydet.error, 'Bilgiler kaydedilemedi') : null} yenile={yenile} />
      {q.isPending && <DurumKutusu durum="yukleniyor" />}
      {q.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Belge türleri okunamadı')} />}
      {q.data !== undefined && (
        <div className="tc-od-form">
          <BilgiFormu taslak={taslak} degistir={taslakYaz} tanim={q.data} />
          {eksik.length > 0 && <p className="tc-od-ipucu" role="status">{`Zorunlu: ${eksik.join(', ')}`}</p>}
        </div>
      )}
    </Pencere>
  );
}
