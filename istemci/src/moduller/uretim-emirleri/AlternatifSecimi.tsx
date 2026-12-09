import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  EmirAlternatifBileseni, EmirAlternatifleriCevabi, EmirAlternatifSecenegi, EmirAlternatifSecGovdesi, EmirKosulSonucu,
} from '#paylasilan/sozlesme/emir-alternatifleri.ts';
import { Dugme, DurumKutusu, IsaretKutusu, Pencere, Rozet, Simge, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import './uretim-emirleri.css';

// 4280 D4: emrin Malzeme sekmesinde hammaddenin üretimdeki alternatifi. Koşul sonucu emrin bağlamıyla sunucuda hesaplanır; ekran yalnız
// gösterir ve kullanıcının teyidini (belirsiz koşul, kapsamı değişmiş onay) gönderir. Düzenleme yetkisi yoksa bölüm çizilmez.
const KOSUL: Record<EmirKosulSonucu, { etiket: string; ton: RozetTonu }> = {
  gecer: { etiket: 'Geçer', ton: 'tamam' },
  'onay-ister': { etiket: 'Müşteri onayıyla', ton: 'bilgi' },
  belirsiz: { etiket: 'Koşul doğrulanamadı', ton: 'uyari' },
  gecmez: { etiket: 'Koşul dışı', ton: 'hata' },
};
const miktar = (m: string | null): string => (m === null ? 'sınırsız' : Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 3 }));
const kartAdi = (x: { kod: string | null; ad: string | null; no: number }) => [x.kod ?? `#${String(x.no)}`, x.ad].filter(Boolean).join(' · ');

export function alternatifAnahtari(emirId: number) { return [...anahtarlar.ayrinti(emirId), 'alternatifler'] as const; }

export function AlternatifSecimi({ emirId }: { emirId: number }) {
  const yetkili = (useOturum().data?.islemler ?? []).includes('uretim-emirleri.duzenle');
  const q = useQuery({
    queryKey: alternatifAnahtari(emirId), enabled: yetkili,
    queryFn: () => api.get<EmirAlternatifleriCevabi>(`/uretim-emirleri/${String(emirId)}/alternatifler`),
  });
  const [secilen, secilenYaz] = useState<EmirAlternatifBileseni | null>(null);
  if (!yetkili) return null;
  return (
    <section className="tc-emir-bolum-adim" aria-label="Alternatif malzeme">
      <h3 className="tc-emir-bolum">Alternatif malzeme</h3>
      {q.isPending && <DurumKutusu durum="yukleniyor" />}
      {q.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Alternatifler okunamadı.')} yenile={() => { void q.refetch(); }} />}
      {q.data && <Liste veri={q.data} sec={secilenYaz} />}
      {q.data && secilen && <SecimPenceresi veri={q.data} bilesen={secilen} kapat={() => secilenYaz(null)} />}
    </section>
  );
}

function Liste({ veri, sec }: { veri: EmirAlternatifleriCevabi; sec: (b: EmirAlternatifBileseni) => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  const geriAl = useMutation({
    mutationFn: (alternatifNo: number) => tekrarKorumaliGonder((d) => api.post(`/uretim-emirleri/${String(veri.emirId)}/alternatif-geri-al`, { alternatifNo, surum: veri.surum }, d), { istekKimligi: kimlik }),
    onSuccess: async () => {
      kimlikYaz(yeniIstekKimligi());
      bildir('tamam', 'Alternatif geri alındı; emir yeniden istenen malzemeyi bekler.');
      await istemci.invalidateQueries({ queryKey: anahtarlar.ayrinti(veri.emirId) });
    },
    onError: (x) => bildir('hata', hataIletisi(x, 'Geri alınamadı.')),
  });
  const sutunlar: Sutun<EmirAlternatifBileseni>[] = [
    { anahtar: 'malzeme', baslik: 'İstenen malzeme', kartTamSatir: true, hucre: (b) => <span className="tc-emir-alt-ikame"><span>{b.anaKod}</span>{b.anaAd && <small>{b.anaAd}</small>}</span> },
    { anahtar: 'ihtiyac', baslik: 'İhtiyaç', hizala: 'sag', kirilmaz: true, hucre: (b) => `${miktar(b.ihtiyac)} ${b.birim ?? ''}`.trim() },
    {
      anahtar: 'durum', baslik: 'Kullanılan', kartTamSatir: true, hucre: (b) => (b.ikame === null
        ? (
          <span className="tc-emir-alt-ikame">
            <span>{b.secenekler.length === 0 ? 'Alternatif tanımlı değil' : 'İstenen malzeme'}</span>
            {b.satinAlmaUymayan && <SatinAlmaNotu x={b.satinAlmaUymayan} />}
          </span>
        )
        : (
          <span className="tc-emir-alt-ikame">
            <span>Alternatif: <span className="tc-emir-ikame-kod">{b.ikame.kod}</span></span>
            {b.ikame.onayNo && <small>Müşteri onayı {b.ikame.onayNo} · {miktar(b.ikame.miktar)} düşüldü</small>}
            {b.ikame.asim && <small className="tc-emir-hata">İhtiyaç onaydan düşülen miktarı aştı</small>}
            <small>{b.ikame.kaynak}</small>
            {b.satinAlmaUymayan && <SatinAlmaNotu x={b.satinAlmaUymayan} />}
          </span>
        )),
    },
    {
      anahtar: 'eylem', baslik: '', hucre: (b) => (b.ikame === null
        ? (veri.acik && b.secenekler.length > 0 && <Dugme simge="layers" onClick={() => sec(b)}>Alternatif seç</Dugme>)
        : (b.ikame.geriAlinir && <Dugme simge="rotate" yukleniyor={geriAl.isPending && geriAl.variables === b.ikame.alternatifNo}
            onClick={() => geriAl.mutate(b.ikame!.alternatifNo)}>Geri al</Dugme>)),
    },
  ];
  return (
    <>
      {!veri.acik && <p className="tc-emir-not">Kapanmış emirde alternatif değiştirilmez.</p>}
      <Tablo etiket="Alternatif malzeme" sutunlar={sutunlar} satirlar={veri.bilesenler} satirAnahtari={(b) => b.anaNo} bosMesaj="Bu emirde hammadde yok." />
    </>
  );
}

function SecimPenceresi({ veri, bilesen, kapat }: { veri: EmirAlternatifleriCevabi; bilesen: EmirAlternatifBileseni; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ilk = bilesen.secenekler.find((x) => x.engel === null) ?? null;
  const [no, noYaz] = useState<number | null>(ilk?.no ?? null);
  const [onayId, onayIdYaz] = useState<number | null>(null);
  const [teyit, teyitYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  const secenek = bilesen.secenekler.find((x) => x.no === no) ?? null;
  const onay = secenek?.onaylar.find((o) => o.id === onayId) ?? null;
  const belirsiz = secenek?.kosul?.sonuc === 'belirsiz';
  const kapsam = onay?.ozetDegisti === true;
  const ppap = secenek?.ppap === true;
  const eksik = secenek === null ? 'Bir alternatif seçin.'
    : secenek.kosul?.sonuc === 'onay-ister' && onay === null ? 'Müşteri onayını seçin.'
      : (belirsiz || kapsam || ppap) && !teyit ? 'Uyarıyı okuyup onaylayın.' : null;
  const gonder = useMutation({
    mutationFn: (g: EmirAlternatifSecGovdesi) => tekrarKorumaliGonder((d) => api.post(`/uretim-emirleri/${String(veri.emirId)}/alternatif-sec`, g, d), { istekKimligi: kimlik }),
    onSuccess: async () => {
      kimlikYaz(yeniIstekKimligi());
      bildir('tamam', `${bilesen.anaKod} yerine ${secenek?.kod ?? 'alternatif'} kullanılacak.`);
      kapat();
      await istemci.invalidateQueries({ queryKey: anahtarlar.ayrinti(veri.emirId) });
    },
    onError: (x) => hataYaz(hataIletisi(x, 'Alternatif seçilemedi.')),
  });
  const secimDegisti = (n: number) => { noYaz(n); onayIdYaz(null); teyitYaz(false); hataYaz(null); };
  return (
    <Pencere acik kapat={kapat} baslik={`${bilesen.anaKod} için alternatif`} tur="yan" alt={(
      <div className="tc-emir-ust tc-emir-alt-altbilgi">
        {eksik !== null && !gonder.isPending && <span className="tc-emir-not" role="status">{eksik}</span>}
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={eksik !== null} yukleniyor={gonder.isPending} onClick={() => {
          if (secenek === null) return;
          gonder.mutate({ anaNo: bilesen.anaNo, alternatifNo: secenek.no, onayId: secenek.kosul?.sonuc === 'onay-ister' ? onayId : null, belirsizKabul: belirsiz && teyit, kapsamDegistiKabul: kapsam && teyit, ppapKabul: ppap && teyit, surum: veri.surum });
        }}>Alternatifle değiştir</Dugme>
      </div>
    )}>
      <p className="tc-emir-not">Emrin ihtiyacı {miktar(bilesen.ihtiyac)} {bilesen.birim ?? ''}. Koşul emrin mamulü, siparişinin müşterisi ve üretim adımına göre hesaplanır.</p>
      <fieldset className="tc-emir-alt-liste">
        <legend>Alternatifler</legend>
        {bilesen.secenekler.map((x) => <SecenekSatiri key={x.no} x={x} secili={x.no === no} sec={() => secimDegisti(x.no)} />)}
      </fieldset>
      {secenek?.kosul?.sonuc === 'onay-ister' && (
        <fieldset className="tc-emir-alt-liste">
          <legend>Müşteri onayı</legend>
          {secenek.onaylar.length === 0 && <p className="tc-emir-not">Bu alternatifin müşteri onayı yok; onay Malzemeler'de alternatifin onaylarına girilir.</p>}
          {secenek.onaylar.map((o) => (
            <label key={o.id} className="tc-emir-alt-secenek" data-engelli={o.neden !== null ? '' : undefined}>
              <input type="radio" name="onay" checked={onayId === o.id} disabled={o.neden !== null} onChange={() => { onayIdYaz(o.id); teyitYaz(false); }} />
              <span>
                <b>{o.onayNo}</b> · {o.firmaAd} · kalan {miktar(o.kalan)}
                {o.ozetDegisti && <> <Rozet ton="uyari">Kapsam değişti</Rozet></>}
                {o.neden !== null && <small>{o.neden}</small>}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {(belirsiz || kapsam || ppap) && (
        <div className="tc-emir-alt-uyari" role="alert">
          <Simge ad="alert" boyut="k" />
          <span>
            {belirsiz && <>Koşul bu emirde doğrulanamadı: {secenek?.kosul?.nedenler.join(', ')}. </>}
            {kapsam && <>Onay verildikten sonra alternatifin kapsamı değişti. </>}
            {ppap && <>Mamulün onaylı PPAP'ı var; müşteri onayı olmadan malzeme değişikliği PPAP'ı etkileyebilir. </>}
            Seçim kayda bu notla geçer.
          </span>
          <IsaretKutusu etiket="Okudum, yine de seç" checked={teyit} onChange={(e) => teyitYaz(e.target.checked)} />
        </div>
      )}
      {hata && <p className="tc-emir-hata" role="alert">{hata}</p>}
    </Pencere>
  );
}

function SecenekSatiri({ x, secili, sec }: { x: EmirAlternatifSecenegi; secili: boolean; sec: () => void }) {
  const k = x.kosul === null ? null : KOSUL[x.kosul.sonuc];
  return (
    <label className="tc-emir-alt-secenek" data-engelli={x.engel !== null ? '' : undefined}>
      <input type="radio" name="alternatif" checked={secili} disabled={x.engel !== null} onChange={sec} />
      <span>
        <b>{kartAdi(x)}</b>
        {x.setAdi && <small>{x.setAdi}</small>}
        {k && <> <Rozet ton={k.ton}>{k.etiket}</Rozet></>}
        {x.ekIslem && <small>Ek işlem: {x.ekIslem}</small>}
        {x.engel !== null ? <small>{x.engel}</small> : x.kosul !== null && x.kosul.nedenler.length > 0 && x.kosul.sonuc !== 'gecer' && <small>{x.kosul.nedenler.join(', ')}</small>}
      </span>
    </label>
  );
}

// Risk r5: satın almada alternatifle sipariş verildi ama bu emrin koşuluna uymadığı için emre bağlanmadı; alternatif stokta.
function SatinAlmaNotu({ x }: { x: NonNullable<EmirAlternatifBileseni['satinAlmaUymayan']> }) {
  return <small className="tc-emir-alt-not">Satın alma {x.talepNo} ile {x.alternatifKod} alındı; bu emrin koşuluna uymadı ({x.neden}). Alternatif stokta.</small>;
}
