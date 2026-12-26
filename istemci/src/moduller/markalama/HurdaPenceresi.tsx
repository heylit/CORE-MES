import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { HurdaNedenleriCevabi } from '#paylasilan/sozlesme/durus-nedenleri.ts';
import type { BirimAyrintisi, BirimHurdaCevabi, BirimHurdaGovdesi, HurdaKontrolCevabi, HurdaKontrolGirdisi, HurdaSecenekleriCevabi, HurdaYazmaYolu } from '#paylasilan/sozlesme/markalama.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { HURDA_YAZILMAMA_ADLARI } from './adlar.ts';
import { anahtarlar } from './anahtarlar.ts';

type Operasyon = HurdaSecenekleriCevabi['operasyonlar'][number];
// Emre nasıl geçeceği: yeni hurda (iki yol), yazılmış hurdaya bağlama, aynı parçanın öteki numarası, yalnız seri kaydı.
type Cevap = { yol: HurdaYazmaYolu | 'yazildi' | 'yalniz-seri' } | { yol: 'oteki'; birimId: number };

const secilebilir = (o: Operasyon): boolean => o.kilit === null || o.bagsizHurda > 0;
const yazar = (c: Cevap | null): c is { yol: HurdaYazmaYolu } => c?.yol === 'saglam' || c?.yol === 'sayilmadi';
const ayni = (a: Cevap | null, b: Cevap): boolean => a?.yol === b.yol && (a.yol !== 'oteki' || b.yol !== 'oteki' || a.birimId === b.birimId);

function Secenek({ ad, not, secili, kapali = false, sec }: { ad: string; not?: string | null; secili: boolean; kapali?: boolean; sec: () => void }) {
  return (
    <button type="button" className="tc-mrk-secenek" aria-pressed={secili} disabled={kapali} onClick={sec}>
      <span>{ad}</span>
      {not != null && <small>{not}</small>}
    </button>
  );
}

// Sunucu yazmayı dener ve geri alır; stok, lot, engel ve uyarı o denemeden okunur.
function Etki({ operasyon, yol, k, sevkEdilen }: { operasyon: Operasyon; yol: HurdaYazmaYolu; k: HurdaKontrolCevabi; sevkEdilen: string | null }) {
  const { saglam, hurda } = k.gorulen;
  return (
    <section aria-label="Yazılacaklar" className="tc-mrk-form">
      <h3 className="tc-mrk-alt-baslik">Yazılınca</h3>
      <dl className="tc-mrk-bilgi">
        <dt>OP {operasyon.opNo} sağlam</dt><dd className="mono">{yol === 'saglam' ? `${String(saglam ?? 0)} → ${String((saglam ?? 0) - 1)}` : `${String(saglam ?? 0)}, değişmez`}</dd>
        <dt>OP {operasyon.opNo} hurda</dt><dd className="mono">{hurda ?? 0} → {(hurda ?? 0) + 1}</dd>
        {k.stok.length > 0 && <><dt>Stok</dt><dd>{k.stok.map((s) => `${s.malzeme}: ${s.fark} ${s.birim}`).join(', ')}</dd></>}
        {k.lotlar.length > 0 && <><dt>Azalan lot</dt><dd className="mono">{k.lotlar.join(', ')}</dd></>}
        {sevkEdilen !== null && <><dt>Sevk edilen</dt><dd><span className="mono">{sevkEdilen}</span> adet; parça sevk edildiyse vazgeçin</dd></>}
      </dl>
      {k.yenidenAcilir && <Bant ton="uyari">OP {operasyon.opNo} bitmişti, yeniden açılır.</Bant>}
      {k.engeller.length > 0 && <Bant ton="uyari" baslik="Kaydedilirse"><ul className="tc-mrk-liste">{k.engeller.map((x) => <li key={`${String(x.isEmriId)}${x.metin}`}>{x.metin}</li>)}</ul></Bant>}
      {k.uyarilar.length > 0 && <Bant ton="bilgi"><ul className="tc-mrk-liste">{k.uyarilar.map((x) => <li key={x}>{x}</li>)}</ul></Bant>}
    </section>
  );
}

const OKUNMADI: HurdaSecenekleriCevabi = { operasyonlar: [], secili: null, otekiler: [], yalnizSeri: null, sevkEdilen: null, kisiler: [] };

export function HurdaPenceresi({ birim, kapat }: { birim: BirimAyrintisi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const secenekler = useQuery({
    queryKey: anahtarlar.hurdaSecenekleri(birim.id), queryFn: () => api.get<HurdaSecenekleriCevabi>(`/markalama/birimler/${birim.id}/hurda`), gcTime: 0, retry: false,
  });
  const s = secenekler.data ?? OKUNMADI;
  const [nedenId, nedenIdYaz] = useState('');
  const [aciklama, aciklamaYaz] = useState('');
  // Kişi dokunana dek sunucunun önerisi geçerlidir; operasyon değişince cevap ve üreten baştan sorulur.
  const [secilenOperasyon, operasyonYaz] = useState<number | null>(null);
  const [secilenCevap, cevapYaz] = useState<Cevap | null>(null);
  const [secilenUreten, uretenYaz] = useState<string | null>(null);
  const isEmriId = secilenOperasyon ?? s.secili;
  const operasyon = s.operasyonlar.find((o) => o.isEmriId === isEmriId) ?? null;
  const oneri = operasyon?.onSecim ?? null;
  // Kapalı emirde bağlanabilecek hurda varsa o hurdanın bu parçanın olup olmadığını yalnız kişi bilir; öneri yapılmaz.
  const baglanabilir = s.yalnizSeri === null ? [] : s.operasyonlar.filter((o) => o.bagsizHurda > 0);
  const cevap: Cevap | null = secilenCevap ?? (baglanabilir.length > 0 ? null : s.yalnizSeri !== null ? { yol: 'yalniz-seri' } : oneri === null ? null : { yol: oneri });
  const ureten = secilenUreten ?? (operasyon?.operatorId == null ? '' : String(operasyon.operatorId));
  const nedenler = useQuery({ queryKey: anahtarlar.hurdaNedenleri, queryFn: () => api.get<HurdaNedenleriCevabi>('/hurda-nedenleri?yalnizAktif=true') });

  const deneme: HurdaKontrolGirdisi | null = yazar(cevap) && operasyon !== null && nedenId !== '' && ureten !== ''
    ? { yol: cevap.yol, isEmriId: operasyon.isEmriId, operatorId: Number(ureten), hurdaNedeniId: Number(nedenId) } : null;
  const kontrol = useQuery({
    queryKey: ['markalama-hurda-kontrolu', birim.id, birim.surum, deneme], enabled: deneme !== null, gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    // Aynı kimlik, araya giren kayıttan önceki sonucu geri verirdi.
    queryFn: () => api.post<HurdaKontrolCevabi>(`/markalama/birimler/${birim.id}/hurda/kontrol`, deneme, { arkaPlan: true, kayitDegil: true, istekKimligi: yeniIstekKimligi() }),
  });
  const k = deneme !== null && !kontrol.isFetching ? kontrol.data : undefined;
  // Hiçbir operasyona yazılamadığı ancak denemede anlaşılabilir.
  const yalnizSeri = s.yalnizSeri ?? k?.yalnizSeri ?? null;

  const yaz = useKorumaliKomut<BirimHurdaGovdesi, BirimHurdaCevabi>({
    gonder: (g, d) => api.post(`/markalama/birimler/${birim.id}/hurda`, g, d),
    onSuccess: async (b) => {
      bildir('tamam', [`${b.seriNo} hurdaya ayrıldı.`, ...b.uyarilar].join(' '));
      kapat();
      await Promise.all(['markalama', 'uretim-emirleri', 'stok'].map((x) => istemci.invalidateQueries({ queryKey: [x] })));
    },
    // Ret, pencere açıkken bir şeyin değiştiğini gösterir: sayılar ve deneme yenilenir, kişi yeni sonucu görür.
    onError: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); if (deneme !== null) void kontrol.refetch(); },
  });

  const hurda = ((): BirimHurdaGovdesi['hurda'] | null => {
    if (cevap === null) return null;
    if (cevap.yol === 'oteki') return cevap;
    if (cevap.yol === 'yalniz-seri') return yalnizSeri === null || aciklama.trim() === '' ? null : { yol: 'yalniz-seri' };
    if (operasyon === null) return null;
    if (cevap.yol === 'yazildi') return operasyon.bagsizHurda === 0 ? null : { yol: 'yazildi', isEmriId: operasyon.isEmriId };
    if (deneme === null || k === undefined || k.ret !== null) return null;
    return { yol: deneme.yol, isEmriId: deneme.isEmriId, operatorId: deneme.operatorId, gorulen: k.gorulen, lotlar: k.lotlar, onaylanan: k.engeller };
  })();
  const kaydet = () => {
    if (hurda !== null) yaz.mutate({ hurdaNedeniId: Number(nedenId), aciklama: aciklama.trim() === '' ? null : aciklama.trim(), surum: birim.surum, hurda });
  };
  const eksik = nedenId === '' ? 'Hurda nedenini seçin.' : cevap === null ? (s.yalnizSeri === null ? 'Parçanın nasıl sayıldığını seçin; neyin değişeceği burada yazar.' : 'Hurdanın nereye yazılacağını seçin.')
    : yazar(cevap) && ureten === '' ? 'Üreteni seçin; neyin değişeceği burada yazar.'
      : cevap.yol === 'yalniz-seri' && aciklama.trim() === '' ? 'Açıklama yazın.' : null;
  // Düğme altta sabit, sonuç formun sonundadır: geri alınamayan kayıttan önce etkisi, reddinde nedeni kişinin önüne gelir.
  const denemeHatasi = deneme !== null && kontrol.isError && !kontrol.isFetching;
  const sonucRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (k !== undefined || denemeHatasi || yaz.isError) sonucRef.current?.scrollIntoView?.({ block: 'start' });
  }, [k, denemeHatasi, yaz.isError]);
  const sec = (c: Cevap) => { yaz.reset(); cevapYaz(c); };
  const cevapSecenegi = (c: Cevap, ad: string, not?: string) => <Secenek ad={ad} not={not} secili={ayni(cevap, c)} sec={() => sec(c)} />;
  return (
    <Pencere
      acik kapat={kapat} baslik={`${birim.seriNo} · Hurda`}
      alt={<>
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="tehlike" simge="trash" yukleniyor={yaz.isPending} disabled={hurda === null || nedenId === ''} onClick={kaydet}>
          {cevap?.yol === 'yalniz-seri' ? 'Yalnız seriyi hurda yap' : 'Hurdaya ayır'}
        </Dugme>
      </>}
    >
      {secenekler.data === undefined ? (
        secenekler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(secenekler.error, 'Emrin operasyonları okunamadı')} yenile={() => { void secenekler.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />
      ) : <div className="tc-mrk-form">
        {nedenler.isError ? <p className="tc-mrk-hata" role="alert">{hataIletisi(nedenler.error, 'Hurda nedenleri okunamadı')}</p> : (
          <Secim
            etiket="Hurda nedeni" required bosSecenek={nedenler.isPending ? 'Okunuyor' : 'Seçin'} value={nedenId} onChange={(o) => nedenIdYaz(o.target.value)}
            secenekler={(nedenler.data?.nedenler ?? []).map((n) => ({ deger: String(n.id), baslik: `${n.kod} · ${n.ad}` }))}
          />
        )}
        {s.yalnizSeri === null && (
          <section aria-label="Operasyon" className="tc-mrk-form">
            <h3 className="tc-mrk-alt-baslik">Parça hangi operasyonda ayrıldı?</h3>
            <div className="tc-mrk-secenekler" role="group" aria-label="Operasyon">
              {s.operasyonlar.map((o) => (
                <Secenek
                  key={o.isEmriId} ad={`OP ${String(o.opNo)} ${o.ad}`} secili={o.isEmriId === isEmriId && cevap?.yol !== 'oteki'} kapali={!secilebilir(o)}
                  not={o.kilit ?? `Sağlam ${String(o.saglam ?? '—')} · Hurda ${String(o.hurda ?? '—')}`}
                  sec={() => { yaz.reset(); operasyonYaz(o.isEmriId); cevapYaz(null); uretenYaz(null); }}
                />
              ))}
            </div>
          </section>
        )}
        {(operasyon !== null || s.otekiler.length > 0 || yalnizSeri !== null) && (
          <section aria-label="Sayım" className="tc-mrk-form">
            <h3 className="tc-mrk-alt-baslik">{s.yalnizSeri === null ? 'Bu parça orada nasıl sayıldı?' : 'Hurda nereye yazılsın?'}<span className="tc-alan-zorunlu" aria-hidden="true"> *</span></h3>
            {yalnizSeri !== null && <Bant ton="uyari">Hurda emre yazılamıyor: {HURDA_YAZILMAMA_ADLARI[yalnizSeri]}.</Bant>}
            <div className="tc-mrk-secenekler" role="group" aria-label="Sayım">
              {s.yalnizSeri === null && operasyon !== null && operasyon.kilit === null && <>
                {cevapSecenegi({ yol: 'saglam' }, 'Sağlam sayıldı', 'Sağlam 1 azalır, hurda 1 artar')}
                {cevapSecenegi({ yol: 'sayilmadi' }, 'Hiç sayılmadı', 'Yalnız hurda 1 artar')}
              </>}
              {s.yalnizSeri === null && operasyon !== null && operasyon.bagsizHurda > 0 && cevapSecenegi({ yol: 'yazildi' }, 'Hurdası zaten yazıldı', `Serisi yazılmamış ${String(operasyon.bagsizHurda)} hurda var; sayı değişmez`)}
              {baglanabilir.map((o) => (
                <Secenek
                  key={o.isEmriId} ad={`OP ${String(o.opNo)} hurdası zaten yazıldı`} not={`Serisi yazılmamış ${String(o.bagsizHurda)} hurda var; sayı değişmez`}
                  secili={cevap?.yol === 'yazildi' && isEmriId === o.isEmriId} sec={() => { operasyonYaz(o.isEmriId); sec({ yol: 'yazildi' }); }}
                />
              ))}
              {s.otekiler.map((x) => (
                <Secenek key={x.birimId} ad={`Aynı parça: ${x.seriNo}`} not={`OP ${String(x.opNo)} hurdasında; sayı değişmez`} secili={ayni(cevap, { yol: 'oteki', birimId: x.birimId })} sec={() => sec({ yol: 'oteki', birimId: x.birimId })} />
              ))}
              {yalnizSeri !== null && cevapSecenegi({ yol: 'yalniz-seri' }, 'Yalnız seri kaydı hurda olsun', 'Emrin sayısı ve stok değişmez; açıklama gerekir')}
            </div>
          </section>
        )}
        {yazar(cevap) && operasyon !== null && (
          <Secim
            etiket="Üreten" required bosSecenek="Seçin" value={ureten} onChange={(o) => uretenYaz(o.target.value)}
            secenekler={s.kisiler.map((x) => ({ deger: String(x.id), baslik: x.ad }))}
          />
        )}
        <CokSatir etiket="Açıklama" required={cevap?.yol === 'yalniz-seri'} maxLength={300} value={aciklama} onChange={(o) => aciklamaYaz(o.target.value)} />
        {eksik !== null && <p className="tc-mrk-ipucu">{eksik}</p>}
        <div ref={sonucRef} className="tc-mrk-form tc-mrk-etki">
          {yaz.isError && <Bant ton="hata">{hataIletisi(yaz.error, 'Hurda yazılamadı')}</Bant>}
          {deneme !== null && kontrol.isFetching && <DurumKutusu durum="yukleniyor" />}
          {denemeHatasi && <Bant ton="hata" baslik="Yazılamaz">{hataIletisi(kontrol.error, 'Kontrol yapılamadı')}</Bant>}
          {k !== undefined && k.ret !== null && <Bant ton="hata" baslik="Yazılamaz">{k.ret}</Bant>}
          {k !== undefined && k.ret === null && operasyon !== null && <Etki operasyon={operasyon} yol={deneme!.yol} k={k} sevkEdilen={s.sevkEdilen} />}
        </div>
      </div>}
    </Pencere>
  );
}
