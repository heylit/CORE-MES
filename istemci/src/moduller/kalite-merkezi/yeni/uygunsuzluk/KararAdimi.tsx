import { useEffect, useState } from 'react';
import { Bant, CokSatir, Dugme, IsaretKutusu, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useAcilisParcasi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { bugun } from '../kurallar.ts';
import type { Ncr, Vir } from '../tipler.ts';
import { yeniKimlik } from '../veri.ts';
import { kararYazilmis, musteriMrb, VIR_TASLAK } from '../vir/vir-kurallari.ts';
import { kararsizMi, sonCevap, virDurumu } from './asama.ts';
import { Bolum, useAdimYazimi, useYazili } from './ortak.tsx';
import type { AdimOzellikleri } from './KayitPenceresi.tsx';
import { DOF_ACILDI, KARARLAR, kararYaz, kisaKarar, musteriGerekir, talepOf, yeniDof, yeniTalep } from './yazma.ts';

// Ürün kararı. Müşteri onayı isteyen karar burada yazılmaz: talep taslağı açılır, kararı müşterinin cevabı yazar.
export function KararAdimi({ veri, yetki, komut, o, n: canli, ncrYaz, vazgec, talepAcildi, yaziyor }: AdimOzellikleri & { n: Ncr; yaziyor: (evet: boolean) => void; vazgec?: () => void; talepAcildi: (kimlik: string) => void }) {
  const { bildir } = useBildirim();
  const taslak = o.virler.find((v) => virDurumu(v) === VIR_TASLAK) ?? null;
  const [secim, secimYaz] = useState('');
  const [gerekce, gerekceYaz] = useState('');
  const dofVar = o.dofler.length > 0;
  const [dofAc, dofAcYaz] = useState(canli.ciddiyet !== 'Minör');
  const [secilmedi, secilmediYaz] = useState(false);
  // Yanıtı kaybolan yazma yinelenince ikinci kayıt açılmasın.
  const [kimlikler] = useState(() => ({ dof: yeniKimlik('capa'), vir: yeniKimlik('vir') }));
  const yazili = secim !== '' || gerekce.trim() !== '';
  useYazili(yazili);
  useEffect(() => { yaziyor(yazili); return () => { yaziyor(false); }; }, [yazili]);
  const { kayit: n, yeni, al } = useAcilisParcasi<Ncr>(canli, (x) => [x.mrb, x.mrbGerekce, x.durum], yazili);
  const birak = () => { secimYaz(''); gerekceYaz(''); };
  const adim = useAdimYazimi(yeni === null ? undefined : () => { al(yeni); birak(); });

  const cevap = kararsizMi(n) ? sonCevap(o.virler) : null, cevapMrb = cevap === null ? null : musteriMrb(cevap);
  const secenekler = yetki.kapat ? KARARLAR : KARARLAR.filter(musteriGerekir);
  const musteriye = musteriGerekir(secim);

  const dofYaz = async () => {
    try {
      await komut.kaydet('capa', yeniDof(n, veri, kimlikler.dof, bugun()));
      await komut.degistir('ncr', n, (g) => (g.durum === DOF_ACILDI || g.durum === 'Kapalı' ? null : { durum: DOF_ACILDI }));
    } catch (e) {
      bildir('hata', `Karar kaydedildi ama DÖF tamamlanamadı: ${hataIletisi(e, 'bilinmeyen hata')} DÖF açılmadıysa İşlemler menüsünden açın.`);
    }
  };
  const kaydet = () => {
    if (secim === '') { secilmediYaz(true); return; }
    adim.yaz(async () => {
      if (musteriye) {
        const v: Vir = taslak === null ? yeniTalep(n, veri, kimlikler.vir, bugun(), secim, gerekce) : { ...taslak, talep: talepOf(secim), ...(gerekce.trim() === '' ? {} : { gerekce: gerekce.trim() }) };
        await komut.kaydet('vir', v);
        talepAcildi(v._id);
      } else {
        const yazilan = await ncrYaz(kararYaz(n, secim, gerekce));
        if (yazilan === null) return;
        if (dofAc && !dofVar) await dofYaz();
        vazgec?.();
      }
      birak();
    });
  };
  const cevabiYaz = () => { if (cevap !== null && cevapMrb !== null) adim.yaz(() => ncrYaz(kararYazilmis(n, cevap, cevapMrb))); };

  if (!yetki.yaz) return <Bolum baslik="Ürün kararı" alt={<Rozet ton="uyari">Bekliyor</Rozet>}><p className="tc-km-soluk">Kararı kalite mühendisi verir.</p></Bolum>;
  return (
    <Bolum baslik="Ürün kararı" etkin alt={<Rozet ton="uyari">{kararsizMi(n) ? 'Sırada' : 'Değiştiriliyor'}</Rozet>}>
      {cevap !== null && cevapMrb !== null && yetki.kapat && (
        <Bant ton="uyari" eylem={<Dugme tur="birincil" yukleniyor={adim.suruyor} onClick={cevabiYaz}>Kararı uygunsuzluğa yaz</Dugme>}>
          {cevap.no} için müşterinin cevabı işlendi, uygunsuzluğa yazılmadı: {kisaKarar(cevapMrb)}.
        </Bant>
      )}
      {!kararsizMi(n) && <p className="tc-km-soluk">Şu anki karar: {n.mrb}</p>}
      <div className="tc-km-u-secenekler" role="group" aria-label="Karar">
        {secenekler.map((k) => <Dugme key={k} aria-pressed={secim === k} disabled={adim.suruyor} onClick={() => { secimYaz(k); secilmediYaz(false); }}>{k}</Dugme>)}
      </div>
      {!yetki.kapat && <p className="tc-km-soluk">Öteki kararları kalite mühendisi verir; siz müşteri onayı talebini hazırlayabilirsiniz.</p>}
      {secilmedi && <p className="tc-km-u-hata" role="alert">Karar seçin.</p>}
      {musteriye && <Bant>Bu karar müşteri onayı ister: talep kaydın bilgileriyle hazırlanır, karar müşterinin cevabıyla yazılır.</Bant>}
      <CokSatir etiket={musteriye ? 'Teknik gerekçe' : 'Gerekçe'} rows={2} value={gerekce} onChange={(e) => { gerekceYaz(e.target.value); }} />
      {adim.hata}
      <div className="tc-km-u-ayir">
        {!musteriye && !dofVar && <IsaretKutusu etiket="Tekrarını önlemek için DÖF aç" checked={dofAc} onChange={(e) => { dofAcYaz(e.target.checked); }} />}
        <span className="tc-km-u-sira">
          {vazgec && <Dugme disabled={adim.suruyor} onClick={() => { birak(); vazgec(); }}>Vazgeç</Dugme>}
          <Dugme tur="birincil" yukleniyor={adim.suruyor} onClick={kaydet}>{musteriye ? 'Müşteri onayı iste' : 'Kararı kaydet'}</Dugme>
        </span>
      </div>
    </Bolum>
  );
}
