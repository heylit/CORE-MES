import type { SiniflandirmaCevabi, SiniflandirmaIcerigi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { DurumKutusu, Girdi, IsaretKutusu, Rozet } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import {
  FAALIYET_ADLARI, FAALIYET_SIRASI, TUR_BASLIGI, anahtar, kategoriAdi, turGruplari, useFirmaSiniflandirmasi, useSiniflandirmaSecenekleri, type FaaliyetTuru,
} from './siniflandirma.ts';

// Sözleşmedeki SINIFLANDIRMA_NOT_SINIRI ile aynı; istemci sözleşmeden değer ithal etmez (zod pakete girmesin), sunucu yine denetler.
const SINIFLANDIRMA_NOT_SINIRI = 200;

// Formdaki seçim: kategori anahtarı (`tür|kod`) -> notu. Alan adları sunucunun hata alanlarıyla aynıdır.
export interface SiniflandirmaSecimi { faaliyetTurleri: readonly FaaliyetTuru[]; kategoriler: Readonly<Record<string, string>>; sektorler: readonly string[] }
export const siniflandirmaSecimi = (m: SiniflandirmaCevabi | null): SiniflandirmaSecimi => ({
  faaliyetTurleri: m?.faaliyetTurleri ?? [],
  kategoriler: Object.fromEntries((m?.kategoriler ?? []).map((k) => [anahtar(k.tur, k.kod), k.aciklama ?? ''])),
  sektorler: m?.sektorler.map((s) => s.kod) ?? [],
});
export function siniflandirmaGovdesi(s: SiniflandirmaSecimi): SiniflandirmaIcerigi {
  return {
    kategoriler: Object.entries(s.kategoriler).map(([a, not]) => {
      const [tur, kod] = a.split('|') as [SiniflandirmaIcerigi['kategoriler'][number]['tur'], string];
      return { tur, kod, aciklama: not.trim() === '' ? null : not.trim() };
    }),
    sektorler: [...s.sektorler],
    faaliyetTurleri: FAALIYET_SIRASI.filter((t) => s.faaliyetTurleri.includes(t)),
  };
}
const imza = (s: SiniflandirmaSecimi): string => {
  const g = siniflandirmaGovdesi(s);
  return JSON.stringify([g.kategoriler.map((k) => `${k.tur}|${k.kod}|${k.aciklama ?? ''}`).sort(), [...g.sektorler].sort(), g.faaliyetTurleri]);
};
// Değişmeyen sınıflandırma gönderilmez: faaliyet türü eksik eski tedarikçinin telefonu düzeltilirken kayıt durmasın.
export const siniflandirmaDegisti = (ilk: SiniflandirmaSecimi, son: SiniflandirmaSecimi): boolean => imza(ilk) !== imza(son);

const degistir = <T,>(l: readonly T[], x: T, acik: boolean): T[] => (acik ? [...l, x] : l.filter((y) => y !== x));

// Formun "Ne yapar, ne satar" bölümü. Pasif ya da ağaçtan kalkmış kayıtlı kategori adıyla (ya da koduyla) seçili kalır; işareti
// kaldırılırsa listeden düşer. Kategori listesi okunamazsa bölüm kapalıdır, firmanın öteki alanları yine kaydedilir.
export function SiniflandirmaAlanlari({ secim, yaz, mevcut, tedarikci, hata }: {
  secim: SiniflandirmaSecimi; yaz: (y: Partial<SiniflandirmaSecimi>) => void; mevcut: SiniflandirmaCevabi | null; tedarikci: boolean;
  hata: (alan: keyof SiniflandirmaSecimi) => string | undefined;
}) {
  const secenekler = useSiniflandirmaSecenekleri();
  const veri = secenekler.data;
  if (secenekler.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (secenekler.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(secenekler.error, 'Seçenekler alınamadı')} yenile={() => { void secenekler.refetch(); }} />;
  if (veri?.agacVar !== true) return <DurumKutusu durum="hata" mesaj="Kategori listesi okunamadı; sınıflandırma şimdi değiştirilemez, öteki alanlar kaydedilir." />;
  const secili = (a: string) => a in secim.kategoriler;
  const isaretle = (a: string, acik: boolean) => {
    const { [a]: _kalkan, ...kalan } = secim.kategoriler;
    yaz({ kategoriler: acik ? { ...kalan, [a]: '' } : kalan });
  };
  const agacta = new Set(veri.kategoriler.map((d) => anahtar(d.tur, d.kod)));
  const listedeYok = (mevcut?.kategoriler ?? []).filter((k) => !agacta.has(anahtar(k.tur, k.kod)));
  const oge = (a: string, ad: string, etiket = ad) => (
    <div key={a} className="tc-mt-snf-oge">
      <IsaretKutusu etiket={etiket} checked={secili(a)} onChange={(o) => { isaretle(a, o.target.checked); }} />
      {secili(a) && (
        <Girdi etiket={`${ad} notu`} placeholder="Örn. standart, en büyük parça, malzeme" maxLength={SINIFLANDIRMA_NOT_SINIRI} autoComplete="off"
          value={secim.kategoriler[a] ?? ''} onChange={(o) => { yaz({ kategoriler: { ...secim.kategoriler, [a]: o.target.value } }); }} />
      )}
    </div>
  );
  const uyari = (alan: keyof SiniflandirmaSecimi) => { const h = hata(alan); return h === undefined ? null : <p className="tc-mt-hata" role="alert">{h}</p>; };
  // Yalnız müşteride kategori ve faaliyet sorulmaz; kayıtlı olan yine görünür ve kaldırılabilir.
  const isGorunur = tedarikci || secim.faaliyetTurleri.length > 0 || Object.keys(secim.kategoriler).length > 0;
  return (
    <div className="tc-mt-snf-form">
      {isGorunur && (
        <fieldset className="tc-mt-snf-grup">
          <legend>Faaliyet türü{tedarikci && <span className="tc-alan-zorunlu" aria-hidden="true"> *</span>}</legend>
          {tedarikci && <p className="tc-mt-snf-ipucu">Kategori ya da sektör seçilirse en az bir tür gerekir; tedarikçi değerlendirmesi buna göre yapılır.</p>}
          <div className="tc-mt-snf-kutular">
            {FAALIYET_SIRASI.map((t, i) => (
              <IsaretKutusu key={t} etiket={FAALIYET_ADLARI[t]} name="faaliyetTurleri" checked={secim.faaliyetTurleri.includes(t)}
                aria-invalid={(i === 0 && hata('faaliyetTurleri') !== undefined) || undefined}
                onChange={(o) => { yaz({ faaliyetTurleri: degistir(secim.faaliyetTurleri, t, o.target.checked) }); }} />
            ))}
          </div>
          {uyari('faaliyetTurleri')}
        </fieldset>
      )}
      <fieldset className="tc-mt-snf-grup">
        <legend>Sektör</legend>
        <div className="tc-mt-snf-kutular">
          {veri.sektorler.filter((s) => s.aktif || secim.sektorler.includes(s.kod)).map((s) => (
            <IsaretKutusu key={s.kod} etiket={s.ad} checked={secim.sektorler.includes(s.kod)}
              onChange={(o) => { yaz({ sektorler: degistir(secim.sektorler, s.kod, o.target.checked) }); }} />
          ))}
        </div>
        {uyari('sektorler')}
      </fieldset>
      {isGorunur && (
        <>
          {turGruplari(veri.kategoriler.filter((d) => d.aktif || secili(anahtar(d.tur, d.kod)))).map((g) => (
            <fieldset key={g.tur} className="tc-mt-snf-grup">
              <legend>{TUR_BASLIGI[g.tur]}</legend>
              <div className="tc-mt-snf-kutular">{g.ogeler.map((d) => oge(anahtar(d.tur, d.kod), d.ad))}</div>
            </fieldset>
          ))}
          {listedeYok.length > 0 && (
            <fieldset className="tc-mt-snf-grup">
              <legend>Listede yok</legend>
              <p className="tc-mt-snf-ipucu">Bu kategoriler artık kategori listesinde değil; işareti kaldırarak karttan çıkarabilirsiniz.</p>
              <div className="tc-mt-snf-kutular">{listedeYok.map((k) => oge(anahtar(k.tur, k.kod), kategoriAdi(k), `${kategoriAdi(k)} (listede yok)`))}</div>
            </fieldset>
          )}
          {uyari('kategoriler')}
          <p className="tc-mt-snf-ipucu">Listede olmayan kategori Malzemeler kategori ayarından eklenir; Kalite onayları aynı listeyi kullanır.</p>
        </>
      )}
    </div>
  );
}

// Karttaki bölüm: boş kalan satır yazılmaz. Yüklenirken boş kalır: kartın üst bölümlerindeki durum iletisiyle yarışmasın.
export function SiniflandirmaOzeti({ firmaId }: { firmaId: number }) {
  const s = useFirmaSiniflandirmasi(firmaId);
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Sınıflandırma alınamadı')} yenile={() => { void s.refetch(); }} />;
  const d = s.data;
  if (d === undefined) return null;
  if (d.faaliyetTurleri.length + d.sektorler.length + d.kategoriler.length === 0) {
    return <p className="tc-mt-yok">{d.faaliyetZorunlu ? 'Faaliyet türü, kategori ve sektör yazılmamış.' : 'Sektör ve kategori yazılmamış.'}</p>;
  }
  return (
    <div className="tc-mt-snf-ozet">
      {d.faaliyetTurleri.length > 0 && (
        <div className="tc-mt-snf-satir">
          <span className="tc-mt-snf-etiket">Faaliyet türü</span>
          <span className="tc-mt-rozetler">{d.faaliyetTurleri.map((t) => <Rozet key={t} gorunum="cizgi">{FAALIYET_ADLARI[t]}</Rozet>)}</span>
        </div>
      )}
      {d.sektorler.length > 0 && (
        <div className="tc-mt-snf-satir">
          <span className="tc-mt-snf-etiket">Sektör</span>
          <span className="tc-mt-rozetler">{d.sektorler.map((x) => <Rozet key={x.kod} gorunum="cizgi">{x.ad}</Rozet>)}</span>
        </div>
      )}
      {turGruplari(d.kategoriler).map((g) => (
        <div key={g.tur} className="tc-mt-snf-satir">
          <span className="tc-mt-snf-etiket">{TUR_BASLIGI[g.tur]}</span>
          <ul className="tc-mt-snf-liste">
            {g.ogeler.map((k) => (
              <li key={anahtar(k.tur, k.kod)}>
                <Rozet gorunum="cizgi" ton={k.ad === null ? 'pasif' : 'bilgi'}>{kategoriAdi(k)}</Rozet>
                {k.ad === null && <span className="tc-mt-snf-not">listede yok</span>}
                {k.aciklama && <span className="tc-mt-snf-not">{k.aciklama}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
