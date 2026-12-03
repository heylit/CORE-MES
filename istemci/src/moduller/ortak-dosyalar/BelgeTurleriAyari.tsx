import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KAYIT_TURLERI } from '#paylasilan/kayit-aramasi.ts';
import type {
  BaglanabilirKayit, BelgeTuru, BelgeTuruDuzenleGovdesi, BelgeTuruGovdesi, BelgeTurleriCevabi, BilgiAlani, BilgiAlaniDuzenleGovdesi, BilgiAlaniGovdesi, BilgiAlaniTuru,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { BAGLANABILIR_KAYITLAR, BILGI_AD_SINIRI } from '#paylasilan/sozlesme/ortak-dosyalar-sabitleri.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useTekGonderim } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useBelgeTurleri } from './BelgeBilgisi.tsx';

// 4179 a (madde 2 a): belge türlerini ve ayrıntı alanlarını yalnız yönetici tanımlar. Tür silinmez, kapatılır; kullanılan alanın
// türü değişmez (sunucu reddeder). Tür alanları listedeki sırayla sorulur.

const ALAN_TURU_ADI: Record<BilgiAlaniTuru, string> = { metin: 'Elle yazılır', kayit: 'Kayıttan seçilir', liste: 'Listeden seçilir' };
const alanTuruMetni = (a: BilgiAlani): string =>
  a.tur === 'kayit' && a.kayitTuru !== null ? `Kayıttan: ${KAYIT_TURLERI[a.kayitTuru].ad}` : a.tur === 'liste' ? `Liste: ${a.secenekler.join(', ')}` : ALAN_TURU_ADI[a.tur];

function useKaydet<G>(yol: (g: G) => string, ileti: string, kapat: () => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useTekGonderim<G, BelgeTurleriCevabi>({
    mutationFn: (g) => api.post<BelgeTurleriCevabi>(yol(g), g, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: async () => { await istemci.invalidateQueries({ queryKey: anahtarlar.kok }); bildir('tamam', ileti); kapat(); },
    onError: (h) => bildir('hata', hataIletisi(h, 'Kaydedilemedi')),
  });
}

function TurPenceresi({ tur, tanim, kapat }: { tur: BelgeTuru | null; tanim: BelgeTurleriCevabi; kapat: () => void }) {
  const [ad, adYaz] = useState(tur?.ad ?? '');
  const [etkin, etkinYaz] = useState(tur?.etkin ?? true);
  const [alanlar, alanlarYaz] = useState<{ alanId: number; zorunlu: boolean }[]>(tur?.alanlar ?? []);
  const ac = useKaydet<BelgeTuruGovdesi>(() => '/ortak-dosyalar/ayarlar/belge-turleri', 'Belge türü açıldı.', kapat);
  const duzenle = useKaydet<BelgeTuruDuzenleGovdesi>(() => `/ortak-dosyalar/ayarlar/belge-turleri/${tur?.id ?? 0}/duzenle`, 'Belge türü kaydedildi.', kapat);
  const govde: BelgeTuruGovdesi = { ad: ad.trim(), etkin, alanlar };
  const secilebilir = tanim.alanlar.filter((a) => a.etkin || alanlar.some((x) => x.alanId === a.id));
  return (
    <Pencere
      acik kapat={kapat} baslik={tur === null ? 'Belge türü ekle' : `Belge türü · ${tur.ad}`}
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme
            tur="birincil" simge="check" disabled={ad.trim() === ''} yukleniyor={ac.isPending || duzenle.isPending}
            onClick={() => (tur === null ? ac.mutate(govde) : duzenle.mutate({ surum: tur.surum, tur: govde }))}
          >
            Kaydet
          </Dugme>
        </>
      )}
    >
      <div className="tc-od-form">
        <Girdi etiket="Tür adı" required maxLength={BILGI_AD_SINIRI} value={ad} onChange={(o) => adYaz(o.target.value)} autoFocus />
        <IsaretKutusu etiket="Açık (yüklemede seçilebilir)" checked={etkin} onChange={(o) => etkinYaz(o.target.checked)} />
        <fieldset className="tc-od-tur-alanlari">
          <legend>Sorulan alanlar</legend>
          {secilebilir.map((a) => {
            const secili = alanlar.find((x) => x.alanId === a.id);
            return (
              <div key={a.id} className="tc-od-tur-alani">
                <IsaretKutusu
                  etiket={a.ad} checked={secili !== undefined}
                  onChange={(o) => alanlarYaz(o.target.checked ? [...alanlar, { alanId: a.id, zorunlu: false }] : alanlar.filter((x) => x.alanId !== a.id))}
                />
                <IsaretKutusu
                  etiket="Zorunlu" aria-label={`${a.ad} zorunlu`} disabled={secili === undefined} checked={secili?.zorunlu ?? false}
                  onChange={(o) => alanlarYaz(alanlar.map((x) => (x.alanId === a.id ? { ...x, zorunlu: o.target.checked } : x)))}
                />
              </div>
            );
          })}
        </fieldset>
        <p className="tc-od-ipucu">Alanlar işaretlediğiniz sırayla sorulur. Kapatılan tür yeni dosyaya verilmez; o türdeki dosyalar türünü korur.</p>
      </div>
    </Pencere>
  );
}

function AlanPenceresi({ alan, kapat }: { alan: BilgiAlani | null; kapat: () => void }) {
  const [ad, adYaz] = useState(alan?.ad ?? '');
  const [tur, turYaz] = useState<BilgiAlaniTuru>(alan?.tur ?? 'metin');
  const [kayitTuru, kayitTuruYaz] = useState<BaglanabilirKayit>(alan?.kayitTuru ?? 'malzeme');
  const [secenekler, seceneklerYaz] = useState((alan?.secenekler ?? []).join('\n'));
  const [etkin, etkinYaz] = useState(alan?.etkin ?? true);
  const ac = useKaydet<BilgiAlaniGovdesi>(() => '/ortak-dosyalar/ayarlar/bilgi-alanlari', 'Alan açıldı.', kapat);
  const duzenle = useKaydet<BilgiAlaniDuzenleGovdesi>(() => `/ortak-dosyalar/ayarlar/bilgi-alanlari/${alan?.id ?? 0}/duzenle`, 'Alan kaydedildi.', kapat);
  const liste = secenekler.split('\n').map((s) => s.trim()).filter((s) => s !== '');
  const govde: BilgiAlaniGovdesi = { ad: ad.trim(), tur, kayitTuru: tur === 'kayit' ? kayitTuru : null, secenekler: tur === 'liste' ? liste : [], etkin };
  return (
    <Pencere
      acik kapat={kapat} baslik={alan === null ? 'Alan ekle' : `Alan · ${alan.ad}`}
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme
            tur="birincil" simge="check" disabled={ad.trim() === '' || (tur === 'liste' && liste.length === 0)} yukleniyor={ac.isPending || duzenle.isPending}
            onClick={() => (alan === null ? ac.mutate(govde) : duzenle.mutate({ surum: alan.surum, alan: govde }))}
          >
            Kaydet
          </Dugme>
        </>
      )}
    >
      <div className="tc-od-form">
        <Girdi etiket="Alan adı" required maxLength={BILGI_AD_SINIRI} value={ad} onChange={(o) => adYaz(o.target.value)} autoFocus />
        <Secim
          etiket="Nasıl girilir" value={tur} onChange={(o) => turYaz(o.target.value as BilgiAlaniTuru)}
          secenekler={(Object.keys(ALAN_TURU_ADI) as BilgiAlaniTuru[]).map((t) => ({ deger: t, baslik: ALAN_TURU_ADI[t] }))}
        />
        {tur === 'kayit' && (
          <Secim
            etiket="Kayıt türü" value={kayitTuru} onChange={(o) => kayitTuruYaz(o.target.value as BaglanabilirKayit)}
            secenekler={BAGLANABILIR_KAYITLAR.map((k) => ({ deger: k, baslik: KAYIT_TURLERI[k].ad }))}
          />
        )}
        {tur === 'liste' && <CokSatir etiket="Seçenekler (her satıra bir tane)" value={secenekler} rows={4} onChange={(o) => seceneklerYaz(o.target.value)} />}
        <IsaretKutusu etiket="Açık (türlere eklenebilir)" checked={etkin} onChange={(o) => etkinYaz(o.target.checked)} />
        {tur === 'kayit' && <p className="tc-od-ipucu">Kayıt, yükleyenin görebildiği kayıtlardan aranır; kayıt yoksa elle de yazılır.</p>}
      </div>
    </Pencere>
  );
}

export function BelgeTurleriAyari() {
  const q = useBelgeTurleri();
  const [turPenceresi, turPenceresiYaz] = useState<BelgeTuru | 'yeni' | null>(null);
  const [alanPenceresi, alanPenceresiYaz] = useState<BilgiAlani | 'yeni' | null>(null);
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Belge türleri okunamadı')} />;
  const tanim = q.data;
  const alanAdi = (id: number) => tanim.alanlar.find((a) => a.id === id)?.ad ?? '';
  const durum = (etkin: boolean) => <Rozet ton={etkin ? 'tamam' : 'bilgi'}>{etkin ? 'Açık' : 'Kapalı'}</Rozet>;
  const turSutunlari: Sutun<BelgeTuru>[] = [
    { anahtar: 'ad', baslik: 'Tür', hucre: (t) => t.ad },
    { anahtar: 'alanlar', baslik: 'Alanlar', kartTamSatir: true, hucre: (t) => t.alanlar.map((a) => `${alanAdi(a.alanId)}${a.zorunlu ? ' *' : ''}`).join(', ') },
    { anahtar: 'durum', baslik: 'Durum', hucre: (t) => durum(t.etkin), csv: (t) => (t.etkin ? 'Açık' : 'Kapalı') },
    { anahtar: 'is', baslik: '', csv: false, sabit: 'sag', hucre: (t) => <Dugme simge="edit" aria-label={`${t.ad} düzenle`} title="Düzenle" onClick={() => turPenceresiYaz(t)} /> },
  ];
  const alanSutunlari: Sutun<BilgiAlani>[] = [
    { anahtar: 'ad', baslik: 'Alan', hucre: (a) => a.ad },
    { anahtar: 'tur', baslik: 'Nasıl girilir', hucre: alanTuruMetni, csv: alanTuruMetni },
    { anahtar: 'durum', baslik: 'Durum', hucre: (a) => durum(a.etkin), csv: (a) => (a.etkin ? 'Açık' : 'Kapalı') },
    { anahtar: 'is', baslik: '', csv: false, sabit: 'sag', hucre: (a) => <Dugme simge="edit" aria-label={`${a.ad} düzenle`} title="Düzenle" onClick={() => alanPenceresiYaz(a)} /> },
  ];
  return (
    <>
      <Kart baslik="Belge türleri" simge="tag" sag={<Dugme simge="plus" onClick={() => turPenceresiYaz('yeni')}>Tür ekle</Dugme>}>
        <Tablo etiket="Belge türleri" kip="kayit" sutunlar={turSutunlari} satirlar={tanim.turler} satirAnahtari={(t) => t.id} bosMesaj="Belge türü yok." />
        <p className="tc-od-ipucu">* zorunlu alan. Yükleyen türü seçince bu alanlar sorulur.</p>
      </Kart>
      <Kart baslik="Ayrıntı alanları" simge="list" sag={<Dugme simge="plus" onClick={() => alanPenceresiYaz('yeni')}>Alan ekle</Dugme>}>
        <Tablo etiket="Ayrıntı alanları" kip="kayit" sutunlar={alanSutunlari} satirlar={tanim.alanlar} satirAnahtari={(a) => a.id} bosMesaj="Alan yok." />
      </Kart>
      {turPenceresi !== null && <TurPenceresi tur={turPenceresi === 'yeni' ? null : turPenceresi} tanim={tanim} kapat={() => turPenceresiYaz(null)} />}
      {alanPenceresi !== null && <AlanPenceresi alan={alanPenceresi === 'yeni' ? null : alanPenceresi} kapat={() => alanPenceresiYaz(null)} />}
    </>
  );
}
