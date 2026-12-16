import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SiniflandirmaCevabi, SiniflandirmaKaydetGovdesi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
// Sözleşmedeki SINIFLANDIRMA_NOT_SINIRI ile aynı; istemci sözleşmeden değer ithal etmez (zod pakete girmesin), sunucu yine denetler.
const SINIFLANDIRMA_NOT_SINIRI = 200;
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Pencere, Rozet, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FAALIYET_ADLARI, FAALIYET_SIRASI, TUR_BASLIGI, anahtar, kategoriAdi, turGruplari, useFirmaSiniflandirmasi, useSiniflandirmaSecenekleri } from './siniflandirma.ts';
import { surumCakismasiMi, useKorumaliEkleme, yazmaIletisi } from './yazma.ts';

type KategoriTuru = SiniflandirmaCevabi['kategoriler'][number]['tur'];

// Kayıt bütün listeyi kartın sürümüyle yazar; kart sürümü artar, ayrıntı ve liste yeniden okunur. Bildirim pencere kapanınca çıkar.
function useKaydet(firmaId: number, kapat: () => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const gonder = useKorumaliEkleme();
  return useMutation({
    mutationFn: (g: SiniflandirmaKaydetGovdesi) => gonder<SiniflandirmaCevabi>(`/musteri-tedarikci/firmalar/${firmaId}/siniflandirma/kaydet`, g),
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.siniflandirma(firmaId), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.ayrinti(firmaId) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.listeler });
      // Başarı bildirimi yok: kart penceresinin başlığını örtüyordu; pencere kapanır, bölüm yeni hali gösterir.
      kapat();
    },
    onError: (hata) => {
      if (surumCakismasiMi(hata)) {
        void istemci.invalidateQueries({ queryKey: anahtarlar.siniflandirma(firmaId) });
        void istemci.invalidateQueries({ queryKey: anahtarlar.ayrinti(firmaId) });
      }
      bildir('hata', yazmaIletisi(hata, 'Sınıflandırma kaydedilemedi.'));
    },
  });
}

// Düzenleme penceresi: sektörler ve kategoriler (tür başlığı altında); seçilen kategoride kısa not. Pasif ya da ağaçtan kalkmış
// kayıtlı kategori adıyla (ya da koduyla) seçili kalır; işareti kaldırılırsa listeden düşer.
export function SiniflandirmaPenceresi({ firmaId, mevcut, kapat }: { firmaId: number; mevcut: SiniflandirmaCevabi; kapat: () => void }) {
  const secenekler = useSiniflandirmaSecenekleri();
  const [sektorler, sektorYaz] = useState<string[]>(mevcut.sektorler.map((s) => s.kod));
  const [faaliyet, faaliyetYaz] = useState(mevcut.faaliyetTurleri);
  const faaliyetEksik = mevcut.faaliyetZorunlu && faaliyet.length === 0;
  const [notlar, notYaz] = useState<Record<string, string>>(
    Object.fromEntries(mevcut.kategoriler.map((k) => [anahtar(k.tur, k.kod), k.aciklama ?? ''])),
  );
  const kaydet = useKaydet(firmaId, kapat);
  const secili = (a: string) => a in notlar;
  const isaretle = (a: string, acik: boolean) => notYaz((n) => {
    if (acik) return { ...n, [a]: '' };
    const { [a]: _kalkan, ...kalan } = n;
    return kalan;
  });
  const veri = secenekler.data;
  const agacta = new Set((veri?.kategoriler ?? []).map((d) => anahtar(d.tur, d.kod)));
  // Ağaçta olmayan kayıtlı kod pencerede kendi bölümünde durur.
  const listedeYok = mevcut.kategoriler.filter((k) => !agacta.has(anahtar(k.tur, k.kod)));
  const gonder = () => {
    const kategoriler = Object.entries(notlar).map(([a, aciklama]) => {
      const [tur, kod] = a.split('|') as [KategoriTuru, string];
      return { tur, kod, aciklama: aciklama.trim() === '' ? null : aciklama.trim() };
    });
    kaydet.mutate({ kategoriler, sektorler, faaliyetTurleri: FAALIYET_SIRASI.filter((t) => faaliyet.includes(t)), surum: mevcut.surum });
  };
  const notAlani = (a: string, ad: string) => secili(a) && (
    <Girdi etiket={`${ad} notu`} placeholder="Örn. standart, en büyük parça, malzeme" maxLength={SINIFLANDIRMA_NOT_SINIRI}
      value={notlar[a] ?? ''} onChange={(o) => { const m = o.target.value; notYaz((n) => ({ ...n, [a]: m })); }} />
  );
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik="Ne yapar, ne satar"
      genis
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={veri?.agacVar !== true || faaliyetEksik} yukleniyor={kaydet.isPending} onClick={gonder}>Kaydet</Dugme>
        </>
      )}
    >
      {secenekler.isPending && <DurumKutusu durum="yukleniyor" />}
      {secenekler.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(secenekler.error, 'Seçenekler alınamadı')} yenile={() => { void secenekler.refetch(); }} />}
      {veri && !veri.agacVar && <DurumKutusu durum="hata" mesaj="Kategori listesi okunamadı; sınıflandırma şimdi kaydedilemez." />}
      {veri?.agacVar === true && (
        <div className="tc-mt-snf-form">
          <fieldset className="tc-mt-snf-grup">
            <legend>Faaliyet türü{mevcut.faaliyetZorunlu && ' *'}</legend>
            <p className="tc-mt-snf-ipucu">{mevcut.faaliyetZorunlu ? 'Tedarikçide en az bir tür seçilir; tedarikçi değerlendirmesi buna göre yapılır.' : 'Firmanın yaptığı iş türü.'}</p>
            <div className="tc-mt-snf-kutular">
              {FAALIYET_SIRASI.map((t) => (
                <IsaretKutusu key={t} etiket={FAALIYET_ADLARI[t]} checked={faaliyet.includes(t)}
                  onChange={(o) => { const acik = o.target.checked; faaliyetYaz((l) => (acik ? [...l, t] : l.filter((x) => x !== t))); }} />
              ))}
            </div>
          </fieldset>
          <fieldset className="tc-mt-snf-grup">
            <legend>Sektör</legend>
            <p className="tc-mt-snf-ipucu">Firmanın çalıştığı ya da hizmet verdiği sektörler.</p>
            <div className="tc-mt-snf-kutular">
              {veri.sektorler.filter((s) => s.aktif || sektorler.includes(s.kod)).map((s) => (
                <IsaretKutusu key={s.kod} etiket={s.ad} checked={sektorler.includes(s.kod)}
                  onChange={(o) => { const acik = o.target.checked; sektorYaz((l) => (acik ? [...l, s.kod] : l.filter((x) => x !== s.kod))); }} />
              ))}
            </div>
          </fieldset>
          {turGruplari(veri.kategoriler.filter((d) => d.aktif || secili(anahtar(d.tur, d.kod)))).map((g) => (
            <fieldset key={g.tur} className="tc-mt-snf-grup">
              <legend>{TUR_BASLIGI[g.tur]}</legend>
              <div className="tc-mt-snf-kutular">
                {g.ogeler.map((d) => {
                  const a = anahtar(d.tur, d.kod);
                  return (
                    <div key={a} className="tc-mt-snf-oge">
                      <IsaretKutusu etiket={d.ad} checked={secili(a)} onChange={(o) => { isaretle(a, o.target.checked); }} />
                      {notAlani(a, d.ad)}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
          {listedeYok.length > 0 && (
            <fieldset className="tc-mt-snf-grup">
              <legend>Listede yok</legend>
              <p className="tc-mt-snf-ipucu">Bu kategoriler artık kategori listesinde değil; işareti kaldırarak karttan çıkarabilirsiniz.</p>
              <div className="tc-mt-snf-kutular">
                {listedeYok.map((k) => {
                  const a = anahtar(k.tur, k.kod);
                  return (
                    <div key={a} className="tc-mt-snf-oge">
                      <IsaretKutusu etiket={`${kategoriAdi(k)} (listede yok)`} checked={secili(a)} onChange={(o) => { isaretle(a, o.target.checked); }} />
                      {notAlani(a, kategoriAdi(k))}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}
          <p className="tc-mt-snf-ipucu">Listede olmayan kategori Malzemeler kategori ayarından eklenir; Kalite onayları aynı listeyi kullanır.</p>
        </div>
      )}
    </Pencere>
  );
}

// Kart sekmesindeki bölüm: sektör rozetleri ve tür başlığı altında kategoriler (notuyla).
// Yüklenirken boş kalır: kartın üst bölümlerindeki durum iletisiyle yarışmasın.
export function SiniflandirmaBolumu({ firmaId, yazabilir }: { firmaId: number; yazabilir: boolean }) {
  const s = useFirmaSiniflandirmasi(firmaId);
  const [acik, acikYaz] = useState(false);
  const d = s.data;
  return (
    <section aria-label="Ne yapar, ne satar">
      <div className="tc-mt-bolum-ust">
        <h3 className="tc-mt-bolum-baslik">Ne yapar, ne satar</h3>
        {yazabilir && d && <Dugme simge="edit" aria-label="Sınıflandırmayı düzenle" onClick={() => acikYaz(true)}>Düzenle</Dugme>}
      </div>
      {s.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(s.error, 'Sınıflandırma alınamadı')} yenile={() => { void s.refetch(); }} />}
      {d && (
        <div className="tc-mt-snf-ozet">
          <div className="tc-mt-snf-satir">
            <span className="tc-mt-snf-etiket">Faaliyet türü</span>
            <span className="tc-mt-rozetler">
              {d.faaliyetTurleri.length === 0
                ? <span className="tc-mt-yok">{d.faaliyetZorunlu ? 'yok, tedarikçide zorunlu' : 'yok'}</span>
                : d.faaliyetTurleri.map((t) => <Rozet key={t} gorunum="cizgi">{FAALIYET_ADLARI[t]}</Rozet>)}
            </span>
          </div>
          <div className="tc-mt-snf-satir">
            <span className="tc-mt-snf-etiket">Sektör</span>
            <span className="tc-mt-rozetler">
              {d.sektorler.length === 0 ? <span className="tc-mt-yok">yok</span> : d.sektorler.map((x) => <Rozet key={x.kod} gorunum="cizgi">{x.ad}</Rozet>)}
            </span>
          </div>
          {d.kategoriler.length === 0 && (
            <div className="tc-mt-snf-satir"><span className="tc-mt-snf-etiket">Kategoriler</span><span className="tc-mt-yok">yok</span></div>
          )}
          {turGruplari(d.kategoriler).map((g) => (
            <div key={g.tur} className="tc-mt-snf-satir">
              <span className="tc-mt-snf-etiket">{TUR_BASLIGI[g.tur]}</span>
              <ul className="tc-mt-snf-liste">
                {g.ogeler.map((k) => (
                  <li key={anahtar(k.tur, k.kod)}>
                    <Rozet ton={k.ad === null ? 'pasif' : k.tur === 'hizmet' ? 'uyari' : 'bilgi'}>{kategoriAdi(k)}</Rozet>
                    {k.ad === null && <span className="tc-mt-snf-not">listede yok</span>}
                    {k.aciklama && <span className="tc-mt-snf-not">{k.aciklama}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {acik && d && <SiniflandirmaPenceresi firmaId={firmaId} mevcut={d} kapat={() => acikYaz(false)} />}
    </section>
  );
}
