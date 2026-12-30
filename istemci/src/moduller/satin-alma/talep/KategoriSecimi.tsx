import type { AcilabilirKategori } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import type { TalepTuru } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, FormHucre } from '../../../ortak/arayuz/index.ts';

type FormTuru = 'malzeme' | 'hizmet';
// Fason talep hizmet kategorisiyle açılır.
export const turuneUyar = (k: Pick<AcilabilirKategori, 'tur'>, tur: TalepTuru): boolean => k.tur === 'ikisi' || (k.tur === 'malzeme') === (tur === 'malzeme');
// Türü formdan değil ihtiyaçtan gelen talebin hazır kategorisi: malzeme URT, hizmet DOP; kişiye kapalıysa türe uyan tek kategori.
export function hazirKategori(liste: readonly AcilabilirKategori[], tur: TalepTuru): AcilabilirKategori | null {
  const uyan = liste.filter((k) => turuneUyar(k, tur));
  return uyan.find((k) => k.onKod === (tur === 'malzeme' ? 'URT' : 'DOP')) ?? (uyan.length === 1 ? uyan[0]! : null);
}

interface Ozellikler {
  sorgu: { data: { kategoriler: AcilabilirKategori[]; acilamaNedeni: string | null } | undefined; isError: boolean; refetch: () => unknown };
  deger: string;
  sec: (k: AcilabilirKategori) => void;
  tur: FormTuru;
  /** Düzenlenen talebin kayıttaki kategorisi; yeni talepte null. */
  kayitli: string | null;
  duzenleme: boolean;
  /** Tür değişemiyorsa nedeni; öbür türün kategorileri kapanır. */
  turKilidi: string | null;
  /** Kategori seçilmeden de gönderilir: üretim adımından ya da satıştan gelen kalem. */
  kendiliginden: boolean;
  hatali: boolean;
}

// Kategori numaranın ön kodunu, talep türünü ve satın alma sorumlusunu belirler; kişi yalnız açabildiklerini görür.
export function KategoriSecimi({ sorgu, deger, sec, tur, kayitli, duzenleme, turKilidi, kendiliginden, hatali }: Ozellikler) {
  const liste = sorgu.data?.kategoriler ?? [];
  const k = liste.find((x) => x.ad === deger) ?? null;
  // Kayıttaki kategori kapanmış ya da kişiye kapalı olabilir: değişmeyen talep onunla kaydedilir.
  const disarida = kayitli !== null && !liste.some((x) => x.ad === kayitli) ? kayitli : null;
  const yazi = hatali ? 'Kategori seçin.'
    : sorgu.isError ? null
    : sorgu.data === undefined ? 'Kategoriler okunuyor.'
    : liste.length === 0 && !duzenleme ? sorgu.data.acilamaNedeni ?? 'Açabildiğiniz kategori yok.'
    : k === null ? (deger !== '' ? 'Talebin kayıtlı kategorisi.' : kendiliginden ? 'Seçilmezse üretim adımının kategorisiyle açılır.' : 'Talep kodunu, türünü ve satın alma sorumlusunu belirler.')
    : [`${k.aciklama === '' ? k.ad : k.aciklama}.`, duzenleme ? (deger === (kayitli ?? '') ? null : 'Talep no değişmez.')
      : [k.siradakiNo === null ? null : `Sıradaki no ${k.siradakiNo}`, k.sorumlu === null ? 'sorumlusu yok, bütün satın alma görür' : `sorumlusu ${k.sorumlu}`].filter(Boolean).join(' · ')].filter(Boolean).join(' ');
  const yaziSatiri = yazi !== null && <p id="talep-kategori-yazi" className={hatali ? 'sa-talep-alan-hata' : 'tc-alan-alt'} role={hatali ? 'alert' : undefined}>{yazi}</p>;
  return (
    <FormHucre genislik="tam" git="kategori">
      <div className="sa-talep-tur-alan sa-talep-kategori" id="talep-kategori" tabIndex={-1} data-hatali={hatali || undefined}>
        <span className="tc-alan-etiket">Kategori <span className="tc-alan-zorunlu" aria-hidden="true">*</span></span>
        {/* Uyarı düğmelerin altında olsa dar ekranda gönder çubuğunun arkasında kalır. */}
        {hatali && yaziSatiri}
        {(liste.length > 0 || disarida !== null) && (
          <div className="sa-talep-kategoriler" role="group" aria-label="Kategori" aria-describedby="talep-kategori-yazi">
            {disarida !== null && <Dugme tur={deger === disarida ? 'birincil' : 'ikincil'} aria-pressed={deger === disarida} disabled={deger !== disarida} title="Yeni seçimde kullanılamaz.">{disarida}</Dugme>}
            {liste.map((x) => {
              const kilit = turKilidi !== null && !turuneUyar(x, tur) ? turKilidi : null;
              return (
                <Dugme key={x.onKod} tur={x.ad === deger ? 'birincil' : 'ikincil'} aria-pressed={x.ad === deger} disabled={kilit !== null} title={kilit ?? x.aciklama} onClick={() => sec(x)}>
                  {x.onKod} · {x.ad}</Dugme>
              );
            })}
          </div>
        )}
        {!hatali && yaziSatiri}
        {sorgu.isError && <p className="tc-alan-alt" id="talep-kategori-yazi">Kategoriler okunamadı. <Dugme simge="rotate" onClick={() => { void sorgu.refetch(); }}>Yeniden dene</Dugme></p>}
      </div>
    </FormHucre>
  );
}
