import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type {
  Soru, SoruListeleriCevabi, SoruListesiAcGovdesi, SoruListesiCevabi, SoruListesiDuzenleGovdesi, SoruListesiSatiri, SoruTaslagiGovdesi,
} from '#paylasilan/sozlesme/denetim-sorulari.ts';
import {
  Bant, CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, IsaretKutusu, KalemTablosu, Kart, OnayPenceresi, Pencere, Rozet, Secim, Simge, useBildirim,
} from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../../../ortak/veri/form.ts';
import { useKorumaliKomut, useTekGonderim } from '../../../../ortak/veri/korumali-komut.ts';
import { useDenetim } from '../baglam.tsx';
import { AZAMI_SORU, BELGELER, bosSoru, formaCevir, govdeyeCevir, hatalari, maddeMetni, tasi, yapistirilaniOku, type SoruFormu } from './kurallar.ts';
import './sorular.css';

// Soru listeleri (4881 D2a): iç denetimde sorulacak sorular. Taslak yazılır, yayımlanır; yayımlanan sürüm değişmez, değişiklik yeni sürümdür.

const UC = '/denetim-hazirlik/soru-listeleri';
const ANAHTAR = ['denetim-hazirlik', 'soru-listeleri'] as const;
const gunMetni = (zaman: string): string => new Date(zaman).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });

function DurumRozetleri({ l }: { l: SoruListesiSatiri }) {
  return (
    <span className="tc-dhs-rozetler">
      {!l.aktif && <Rozet ton="pasif">Kullanılmıyor</Rozet>}
      {l.yayinda ? <Rozet ton="tamam">{`Yayında: sürüm ${String(l.yayinda.no)}, ${String(l.yayinda.soruSayisi)} soru`}</Rozet> : <Rozet ton="pasif">Yayımlanmadı</Rozet>}
      {l.taslak && <Rozet ton="uyari">{`Taslak: ${String(l.taslak.soruSayisi)} soru`}</Rozet>}
    </span>
  );
}

interface ListeFormu { ad: string; departmanNo: string; aktif: boolean }

function ListePenceresi({ acik, kapat, kayit, departmanlar, kaydedildi, yenile }: {
  acik: boolean; kapat: () => void; kayit: SoruListesiCevabi | null; departmanlar: SoruListeleriCevabi['departmanlar'];
  kaydedildi: (l: SoruListesiCevabi) => void; yenile?: () => Promise<SoruListesiCevabi | undefined>;
}) {
  const ilk = (l: SoruListesiCevabi | null): ListeFormu => ({ ad: l?.ad ?? '', departmanNo: l?.departman ? String(l.departman.no) : '', aktif: l?.aktif ?? true });
  const ac = useKorumaliKomut<SoruListesiAcGovdesi, SoruListesiCevabi>({ gonder: (g, deneme) => api.post(UC, g, deneme) });
  const [surum, surumYaz] = useState(kayit?.surum ?? 0);
  const form = useForm<ListeFormu, SoruListesiCevabi>({
    ilk: ilk(kayit),
    dogrula: (d): AlanHatalari => (d.ad.trim() === '' ? { ad: 'Ad boş olamaz.' } : {}),
    kaydet: (d) => {
      const g = { ad: d.ad.trim(), departmanNo: d.departmanNo === '' ? null : Number(d.departmanNo) };
      return kayit === null ? ac.mutateAsync(g) : api.post<SoruListesiCevabi>(`${UC}/${String(kayit.id)}/duzenle`, { ...g, aktif: d.aktif, surum } satisfies SoruListesiDuzenleGovdesi);
    },
    basarili: kaydedildi,
    hataIletisi: 'Soru listesi kaydedilemedi.',
  });
  const secenekler = departmanlar.map((d) => ({ deger: String(d.no), baslik: d.ad }));
  const bagli = kayit?.departman;
  if (bagli && !departmanlar.some((d) => d.no === bagli.no)) secenekler.push({ deger: String(bagli.no), baslik: bagli.ad });
  return (
    <FormPenceresi
      acik={acik} kapat={kapat} baslik={kayit === null ? 'Yeni soru listesi' : 'Listeyi düzenle'} form={form}
      {...(yenile ? { yenile: () => { void yenile().then((l) => { if (l) { surumYaz(l.surum); form.sifirla(ilk(l)); } }); } } : {})}
    >
      <Girdi etiket="Liste adı" required maxLength={120} {...form.alan('ad')} />
      <Secim etiket="Bölüm" ipucu="Liste tek bölüme bağlı değilse boş bırakın." bosSecenek="Bölüm yok" secenekler={secenekler} {...form.alan('departmanNo')} />
      {kayit !== null && <IsaretKutusu etiket="Yeni denetimlerde kullanılsın" checked={form.degerler.aktif} onChange={(e) => { form.degistir({ aktif: e.target.checked }); }} />}
    </FormPenceresi>
  );
}

function YapistirPenceresi({ acik, kapat, ekle }: { acik: boolean; kapat: () => void; ekle: (l: SoruFormu[]) => void }) {
  const [metin, metinYaz] = useState('');
  const { sorular, atlanan, baslik, taninmayan } = yapistirilaniOku(metin);
  const bitir = () => { metinYaz(''); kapat(); };
  return (
    <Pencere
      acik={acik} kapat={bitir} baslik="Excel'den yapıştır"
      alt={(
        <>
          <Dugme onClick={bitir}>Vazgeç</Dugme>
          <Dugme tur="birincil" disabled={sorular.length === 0} onClick={() => { ekle(sorular); bitir(); }}>{sorular.length === 0 ? 'Ekle' : `${String(sorular.length)} soru ekle`}</Dugme>
        </>
      )}
    >
      <CokSatir
        etiket="Sorular" rows={8} value={metin} onChange={(e) => { metinYaz(e.target.value); }}
        ipucu={`Her satır bir soru. Sütun sırası: soru, ${BELGELER.map((b) => b.ad).join(', ')} maddesi. Başlık satırı da yapıştırılırsa sütunlar adına göre yerleşir.`}
      />
      {baslik && <Bant ton="bilgi" rol="status">Başlık satırı eklenmeyecek.</Bant>}
      {taninmayan.length > 0 && <Bant ton="uyari" rol="status">{`Şu sütunlar okunmayacak: ${taninmayan.join(', ')}.`}</Bant>}
      {atlanan > 0 && <Bant ton="uyari" rol="status">{`İlk sütunu boş ${String(atlanan)} satır eklenmeyecek.`}</Bant>}
    </Pencere>
  );
}

function TaslakPenceresi({ acik, kapat, liste, kaydedildi, yenile }: {
  acik: boolean; kapat: () => void; liste: SoruListesiCevabi; kaydedildi: (l: SoruListesiCevabi) => void; yenile: () => Promise<SoruListesiCevabi | undefined>;
}) {
  // Taslak yoksa yeni sürüm yayındaki sorulardan başlar.
  const ilk = (l: SoruListesiCevabi): { sorular: SoruFormu[] } => ({ sorular: formaCevir(l.taslak ? l.taslakSorular : l.yayindakiSorular) });
  const [baslangic] = useState(() => ilk(liste));
  const [temel, temelYaz] = useState(() => JSON.stringify(govdeyeCevir(baslangic.sorular)));
  const [surum, surumYaz] = useState(liste.surum);
  const [yapistir, yapistirYaz] = useState(false);
  const form = useForm<{ sorular: SoruFormu[] }, SoruListesiCevabi>({
    ilk: baslangic,
    dogrula: (d) => hatalari(d.sorular),
    kaydet: (d) => api.post<SoruListesiCevabi>(`${UC}/${String(liste.id)}/taslak`, { sorular: govdeyeCevir(d.sorular), surum } satisfies SoruTaslagiGovdesi),
    basarili: kaydedildi,
    hataIletisi: 'Taslak kaydedilemedi.',
  });
  const { sorular } = form.degerler;
  const kirli = JSON.stringify(govdeyeCevir(sorular)) !== temel;
  useEffect(() => {
    if (!kirli) return undefined;
    const sor = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', sor);
    return () => { window.removeEventListener('beforeunload', sor); };
  }, [kirli]);
  const yaz = (l: SoruFormu[]) => { form.degistir({ sorular: l }); };
  const degistir = (i: number, yama: Partial<SoruFormu>) => { yaz(sorular.map((s, k) => (k === i ? { ...s, ...yama } : s))); };
  const no = (i: number) => String(i + 1);
  const maddeler = (s: SoruFormu) => maddeMetni(govdeyeCevir([s])[0]?.maddeler ?? []);

  return (
    <FormPenceresi
      acik={acik} kapat={kapat} baslik={`${liste.ad}: taslak`} form={form} kaydetMetni="Taslağı kaydet" kirli={kirli}
      yenile={() => { void yenile().then((l) => { if (l) { const y = ilk(l); surumYaz(l.surum); temelYaz(JSON.stringify(govdeyeCevir(y.sorular))); form.sifirla(y); } }); }}
    >
      <div className="tc-dhs-arac">
        <span>{`${String(govdeyeCevir(sorular).length)} soru (en çok ${String(AZAMI_SORU)})`}</span>
        <Dugme simge="file" onClick={() => { yapistirYaz(true); }}>Excel&apos;den yapıştır</Dugme>
      </div>
      {form.hata('sorular') && <Bant ton="hata" rol="alert">{form.hata('sorular')}</Bant>}
      <KalemTablosu
        etiket="Soru" sutunlar={[{ anahtar: 'metin', baslik: 'Soru', genislik: 'genis' }]} satirlar={sorular} satirAnahtari={(s) => s.anahtar}
        bosMesaj="Taslakta soru yok. Soru ekleyin ya da Excel'den yapıştırın."
        hucre={(s, i) => (
          <div className="tc-dhs-hucre">
            <CokSatir etiket={`Soru ${no(i)} metni`} rows={2} value={s.metin} hata={form.hata(`sorular.${String(i)}.metin`)} onChange={(e) => { degistir(i, { metin: e.target.value }); }} />
            {maddeler(s) !== '' && <small>{maddeler(s)}</small>}
          </div>
        )}
        ayrinti={(s, i) => (
          <div className="tc-dhs-ayrinti">
            {BELGELER.map((b) => (
              <Girdi
                key={b.anahtar} etiket={`${b.ad} maddesi`} value={s.maddeler[b.anahtar]} hata={form.hata(`sorular.${String(i)}.${b.anahtar}`)}
                onChange={(e) => { degistir(i, { maddeler: { ...s.maddeler, [b.anahtar]: e.target.value } }); }}
              />
            ))}
            <Dugme disabled={i === 0} aria-label={`Soru ${no(i)} yukarı taşı`} onClick={() => { yaz(tasi(sorular, i, -1)); }}>Yukarı taşı</Dugme>
            <Dugme disabled={i === sorular.length - 1} aria-label={`Soru ${no(i)} aşağı taşı`} onClick={() => { yaz(tasi(sorular, i, 1)); }}>Aşağı taşı</Dugme>
          </div>
        )}
        ayrintiOzeti={(s) => maddeler(s) || 'maddeler ve sıra'}
        ayrintiAcik={(_, i) => BELGELER.some((b) => form.hata(`sorular.${String(i)}.${b.anahtar}`) !== undefined)}
        sil={(i) => { yaz(sorular.filter((_, k) => k !== i)); }}
        ekle={{ metin: 'Soru ekle', yap: () => { yaz([...sorular, bosSoru()]); } }}
      />
      <YapistirPenceresi acik={yapistir} kapat={() => { yapistirYaz(false); }} ekle={(l) => { yaz([...sorular, ...l]); }} />
    </FormPenceresi>
  );
}

function SoruOkuma({ sorular, etiket }: { sorular: readonly Soru[]; etiket: string }) {
  if (sorular.length === 0) return <p>Soru yok.</p>;
  return (
    <ol className="tc-dhs-sorular" aria-label={etiket}>
      {sorular.map((s, i) => <li key={`${String(i)}-${s.metin}`}><span>{s.metin}</span>{s.maddeler.length > 0 && <small>{maddeMetni(s.maddeler)}</small>}</li>)}
    </ol>
  );
}

type Acik = 'liste' | 'taslak' | 'yayim' | null;

function ListeAyrintisi({ id, geri, departmanlar }: { id: number; geri: () => void; departmanlar: SoruListeleriCevabi['departmanlar'] }) {
  const { yetki } = useDenetim();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [acik, acikYaz] = useState<Acik>(null);
  const sorgu = useQuery({ queryKey: [...ANAHTAR, id], queryFn: () => api.get<SoruListesiCevabi>(`${UC}/${String(id)}`) });
  const yeniden = async () => { const s = await sorgu.refetch(); return s.isError ? undefined : s.data; };
  const yazildi = (ileti: string) => (l: SoruListesiCevabi) => {
    istemci.setQueryData([...ANAHTAR, id], l);
    void istemci.invalidateQueries({ queryKey: ANAHTAR, exact: true });
    acikYaz(null);
    bildir('tamam', ileti);
  };
  const yayimla = useTekGonderim<number, SoruListesiCevabi>({
    mutationFn: (surum) => api.post(`${UC}/${String(id)}/yayimla`, { surum }),
    onSuccess: yazildi('Sürüm yayımlandı'),
    onError: (e) => { acikYaz(null); bildir('hata', hataIletisi(e, 'Sürüm yayımlanamadı.')); void sorgu.refetch(); },
  });

  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Soru listesi alınamadı.')} yenile={() => { void sorgu.refetch(); }} />;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  const l = sorgu.data;
  return (
    <>
      <Dugme simge="chev-left" onClick={geri}>Listelere dön</Dugme>
      <Kart
        baslik={l.ad} baslikEki={<DurumRozetleri l={l} />}
        sag={yetki.denetimYazabilir && <Dugme simge="edit" onClick={() => { acikYaz('liste'); }}>Listeyi düzenle</Dugme>}
      >
        <div className="tc-dhs-icerik">
          <p className="tc-dhs-not">{l.departman ? `Bölüm: ${l.departman.ad}` : 'Tek bölüme bağlı değil'}</p>
          {l.taslak && (
            <section aria-label="Taslak">
              <h3>{`Taslak, sürüm ${String(l.taslak.no)}`}</h3>
              <SoruOkuma sorular={l.taslakSorular} etiket="Taslaktaki sorular" />
            </section>
          )}
          {yetki.denetimYazabilir && (
            <div className="tc-dhs-dugmeler">
              <Dugme tur={l.taslak?.soruSayisi ? 'ikincil' : 'birincil'} simge="edit" onClick={() => { acikYaz('taslak'); }}>{l.taslak ? 'Taslağı düzenle' : 'Yeni sürüm hazırla'}</Dugme>
              {l.taslak && l.taslak.soruSayisi > 0 && <Dugme tur="birincil" simge="check" onClick={() => { acikYaz('yayim'); }}>Yayımla</Dugme>}
            </div>
          )}
          {l.yayinda && (
            <section aria-label="Yayındaki sürüm">
              <h3>{`Yayında, sürüm ${String(l.yayinda.no)}${l.yayinda.yayim ? ` (${gunMetni(l.yayinda.yayim)})` : ''}`}</h3>
              <SoruOkuma sorular={l.yayindakiSorular} etiket="Yayındaki sorular" />
            </section>
          )}
        </div>
      </Kart>
      {acik === 'liste' && <ListePenceresi acik kapat={() => { acikYaz(null); }} kayit={l} departmanlar={departmanlar} kaydedildi={yazildi('Liste kaydedildi')} yenile={yeniden} />}
      {acik === 'taslak' && <TaslakPenceresi acik kapat={() => { acikYaz(null); }} liste={l} kaydedildi={yazildi('Taslak kaydedildi')} yenile={yeniden} />}
      <OnayPenceresi
        acik={acik === 'yayim'} baslik="Sürümü yayımla" onayMetni="Yayımla" yukleniyor={yayimla.isPending}
        onayla={() => { yayimla.mutate(l.surum); }} vazgec={() => { acikYaz(null); }}
      >
        <p>{`${String(l.taslak?.soruSayisi ?? 0)} soru yayımlanacak. Yayımlanan sürüm değiştirilemez; düzeltme için yeni sürüm hazırlanır.`}</p>
        {l.yayinda && <p>Başlamış denetimler eski sürümle devam eder.</p>}
      </OnayPenceresi>
    </>
  );
}

export function SoruListeleri() {
  const { yetki } = useDenetim();
  const istemci = useQueryClient();
  // Açık liste adreste durur: tarayıcının geri tuşu listelere döner.
  const [adres, adresYaz] = useSearchParams();
  const secili = /^[1-9]\d{0,8}$/.test(adres.get('liste') ?? '') ? Number(adres.get('liste')) : null;
  const seciliYaz = (id: number | null) => { adresYaz(id === null ? {} : { liste: String(id) }); };
  const [yeni, yeniYaz] = useState(false);
  const sorgu = useQuery({ queryKey: ANAHTAR, queryFn: () => api.get<SoruListeleriCevabi>(UC) });

  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Soru listeleri alınamadı.')} yenile={() => { void sorgu.refetch(); }} />;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  const { listeler, departmanlar } = sorgu.data;
  if (secili !== null) return <div className="tc-dhs"><ListeAyrintisi key={secili} id={secili} geri={() => { seciliYaz(null); }} departmanlar={departmanlar} /></div>;
  return (
    <div className="tc-dhs">
      <Kart
        baslik="Soru listeleri"
        sag={yetki.denetimYazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { yeniYaz(true); }}>Yeni liste</Dugme>}
      >
        <div className="tc-dhs-icerik">
          <p className="tc-dhs-not">İç denetimde sorulacak sorular. Denetim, listenin yayındaki sürümüyle başlar.</p>
          {listeler.length === 0 ? <p>Soru listesi yok.</p> : (
            <ul className="tc-dhs-liste" aria-label="Soru listeleri">
              {listeler.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => { seciliYaz(l.id); }}>
                    <span className="tc-dhs-ad"><b>{l.ad}</b><small>{l.departman?.ad ?? 'Tek bölüme bağlı değil'}</small></span>
                    <DurumRozetleri l={l} />
                    <Simge ad="chev-right" boyut="k" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Kart>
      {yeni && (
        <ListePenceresi
          acik kapat={() => { yeniYaz(false); }} kayit={null} departmanlar={departmanlar}
          kaydedildi={(l) => { istemci.setQueryData([...ANAHTAR, l.id], l); void istemci.invalidateQueries({ queryKey: ANAHTAR, exact: true }); yeniYaz(false); seciliYaz(l.id); }}
        />
      )}
    </div>
  );
}
