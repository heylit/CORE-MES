// Seçilen işleri araca verme penceresi: gün, araçlar ve yükleri; verilemeyen iş nedeniyle yazar ve isteğe girmez.
import { useState } from 'react';
import type { GunPlaniCevabi, SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { aracaVerilmez, aracOnayliMi, aracOzeti, aracRenkleri, aracYukMetni, dagitmaKapali, idariEngel, seferMetni } from './arac-paneli.ts';
import { bugun as bugunGetir, gunKaydir, sayiMetni } from './bicim.ts';
import { gunAdi, isBasligi } from './isler.ts';
import { useAracaVer, useGunPlani, useYeniSefer } from './veri.ts';

export function AracaVerPenceresi({ satirlar, tarih: ilkTarih, isYaz, kapat, verildi }: {
  satirlar: readonly SevkiyatIsi[]; tarih: string; isYaz: boolean; kapat: () => void; verildi: (plan: GunPlaniCevabi, tarih: string) => void;
}) {
  const bugun = bugunGetir();
  const [tarih, tarihYaz] = useState(ilkTarih);
  const plan = useGunPlani(tarih), ver = useAracaVer(), yeniSefer = useYeniSefer(tarih), { bildir } = useBildirim();
  const uygun = satirlar.filter((r) => aracaVerilmez(r, isYaz) === null), uygunsuz = satirlar.filter((r) => aracaVerilmez(r, isYaz) !== null);
  const veri = plan.data, renkler = aracRenkleri(veri), gunKilitli = Boolean(veri?.onaylandi);
  const bilinen = uygun.reduce((t, r) => t + Number(r.kilogram ?? 0), 0), bilinmeyen = uygun.filter((r) => r.kilogram === null).length;
  const gonder = async (aracId: number | null) => {
    if (!veri || uygun.length === 0) return;
    try {
      const p = await ver.gonder(tarih, uygun, aracId, veri);
      if (p === null) return;
      const ad = veri.araclar.find((a) => a.id === aracId)?.ad;
      const kalan = p.yerlesemeyen.length, giren = uygun.length - kalan;
      bildir(kalan > 0 ? 'uyari' : 'tamam', ad !== undefined ? `${giren} iş ${ad} aracına verildi.` : `${giren} iş araçlara dağıtıldı.${kalan > 0 ? ` ${kalan} iş yerleşemedi: ${[...new Set(p.yerlesemeyen.map((x) => x.neden))].join(', ')}.` : ''}`);
      for (const u of p.uyarilar ?? []) bildir('uyari', u);
      verildi(p, tarih);
    } catch (h) { bildir('hata', hataIletisi(h, 'Araca verilemedi')); void plan.refetch(); }
  };
  const seferAc = (aracId: number) => {
    if (veri === undefined || veri.surum === null) return;
    yeniSefer.mutate({ aracId, surum: veri.surum }, { onError: (h) => { bildir('hata', hataIletisi(h, 'Yeni sefer açılamadı')); void plan.refetch(); } });
  };
  return (
    <>
      <Pencere acik kapat={kapat} baslik={uygun.length === 1 ? `${isBasligi(uygun[0]!)} işini araca ver` : `${uygun.length} işi araca ver`} alt={<Dugme onClick={kapat}>Vazgeç</Dugme>}>
        <div className="tc-si-ver tc-sevkiyat">
          <div className="tc-si-ver-gun">
            <FiltreCipleri etiket="Aracın günü" secenekler={[bugun, gunKaydir(bugun, 1)].map((g) => ({ deger: g, baslik: gunAdi(g, bugun) }))} secili={tarih} sec={tarihYaz} />
            <input className="tc-alan-kutu" type="date" aria-label="Başka gün" min={bugun} value={tarih} onChange={(e) => { if (e.target.value >= bugun) tarihYaz(e.target.value); }} />
          </div>
          {uygun.length > 0 && <p>{uygun.length} iş · {bilinen > 0 ? `${bilinmeyen > 0 ? 'en az ' : ''}${sayiMetni(bilinen)} kg` : 'ağırlık bilinmiyor'}{bilinen > 0 && bilinmeyen > 0 ? ` · ${bilinmeyen} işin ağırlığı bilinmiyor` : ''}</p>}
          {uygunsuz.length > 0 && (
            <div className="tc-si-verilmez" role="status"><b>{uygunsuz.length} iş verilmeyecek</b>
              <ul>{uygunsuz.map((r) => <li key={r.anahtar}>{isBasligi(r)}: {aracaVerilmez(r, isYaz)}</li>)}</ul>
            </div>
          )}
          {plan.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(plan.error, 'Araçlar alınamadı')} yenile={() => void plan.refetch()} /> : veri === undefined ? <DurumKutusu durum="yukleniyor" /> : (
            <>
              {gunKilitli && <p className="tc-si-ver-not" role="status">Bu günün planı onaylı; başka gün seçin ya da önce onayı kaldırın.</p>}
              {veri.araclar.length === 0 && <p>Tanımlı araç yok; Araçlar sayfasında eklenir.</p>}
              {veri.araclar.map((a) => {
                const rota = veri.rotalar.find((r) => r.aracId === a.id), dondu = !gunKilitli && rota?.dondu === true, onayli = aracOnayliMi(veri, a.id), sefer = seferMetni(rota?.seferNo), o = aracOzeti(veri, a.id), toplam = o.kilogram + bilinen, asar = toplam > Number(a.kapasiteKilogram), engel = idariEngel(veri, a.id), uyarilar = rota?.idari?.uyarilar ?? [];
                return (
                  <button key={a.id} type="button" className="tc-si-secenek" data-renk={renkler.get(a.id)} disabled={(onayli && !dondu) || engel !== null || uygun.length === 0 || ver.calisiyor || yeniSefer.isPending} onClick={() => { if (dondu) seferAc(a.id); else void gonder(a.id); }}>
                    <i className="tc-si-renk" aria-hidden="true" />
                    <span><b>{a.ad}{a.plaka === null ? '' : ` · ${a.plaka}`}</b><small>{engel !== null ? <span className="tc-si-soforsuz">Seçilemez: {engel}</span> : <>{sefer !== null && !dondu ? `${sefer} · ` : ''}{dondu ? `Döndü; basınca ${String((rota.seferNo) + 1)}. sefer açılır, sonra bir daha basın` : rota?.yolaCikis != null ? 'Yolda; dönünce yeni sefer açılır' : onayli ? 'Onaylı; önce onayı kaldırılır' : o.is === 0 ? (sefer === null ? 'Boş' : 'boş; vermek için basın') : `${o.durak} durak · ${aracYukMetni(o, a.kapasiteKilogram)}`}</>}</small>
                      {engel === null && uyarilar.length > 0 && <small className="tc-si-soforsuz">{uyarilar.join(' · ')}</small>}
                      {asar && !onayli && engel === null && <small data-gec>Bu işlerle {sayiMetni(toplam)} / {sayiMetni(a.kapasiteKilogram)} kg; ikinci sefer gerekebilir</small>}</span>
                  </button>
                );
              })}
              {veri.araclar.length > 1 && uygun.length > 1 && (
                <button type="button" className="tc-si-secenek" disabled={veri.araclar.every((a) => aracOnayliMi(veri, a.id) || idariEngel(veri, a.id) !== null) || dagitmaKapali(veri) !== null || ver.calisiyor} onClick={() => { void gonder(null); }}>
                  <span><b>Araçlara dağıt</b><small>{dagitmaKapali(veri) ?? 'Her işi yolu en az uzatan araca koyar; araçlardaki öteki işlere dokunmaz'}</small></span>
                </button>
              )}
            </>
          )}
        </div>
      </Pencere>
      {ver.pencere}
    </>
  );
}
