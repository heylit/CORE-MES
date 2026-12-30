import { useState } from 'react';
import { Link } from 'react-router-dom';
import { denetimDofuEksikleri, dofunDenetimNosu } from '#paylasilan/denetim-dofu.ts';
import { Bant, CokSatir, Dugme, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useAcilisKaydi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { trd } from '../bicim.ts';
import { Ekler, belgeleri } from '../Ekler.tsx';
import { useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import type { DofAlanlari } from './dof-kurallari.ts';
import type { Dof } from '../tipler.ts';
import '../ncr/ncr.css';
import './dof.css';

export const kaynakSeviyesi = (c: DofAlanlari): string => (c.kaynakSeviye === 'major' ? 'Majör' : c.kaynakSeviye === 'minor' ? 'Minör' : '');
export const kaynakAdi = (c: DofAlanlari): string => `İç denetim ${dofunDenetimNosu(c) ?? 'eski kaydı'}`;

// Bulgunun nereden geldiği; Kalite değiştiremez. Fotoğraf denetimde durur, Denetim sayfasını açamayana yalnız yeri söylenir.
export function DenetimKaynagi({ c }: { c: DofAlanlari }) {
  const denetimGorur = useYetki().var('denetim-hazirlik.oku');
  const no = dofunDenetimNosu(c);
  return (
    <dl className="tc-km3-kaynak" aria-label="Kaynak">
      <div className="tc-km3-kaynak-tam">
        <dt>Kaynak</dt>
        <dd className="tc-km3-kaynak-no">{denetimGorur && no !== null ? <Link to={`/denetim-hazirlik/yeni/ic-denetimler?denetim=${encodeURIComponent(no)}`}>{kaynakAdi(c)}</Link> : kaynakAdi(c)}</dd>
      </div>
      {c.kaynakMadde && <div><dt>Madde</dt><dd>{c.kaynakMadde}</dd></div>}
      {kaynakSeviyesi(c) && <div><dt>Seviye</dt><dd>{kaynakSeviyesi(c)}</dd></div>}
      {c.kaynakAciklama && <div className="tc-km3-kaynak-tam"><dt>Ne görüldü</dt><dd className="tc-km3-uzun">{c.kaynakAciklama}</dd></div>}
      {!denetimGorur && no !== null && <div className="tc-km3-kaynak-tam"><dt>Fotoğraf</dt><dd>Varsa denetim kaydında durur.</dd></div>}
    </dl>
  );
}

const ekVarMi = (veri: Pick<KmVerisi, 'belge'>, c: Pick<Dof, '_id'>): boolean => belgeleri(veri, 'capa', c._id).length > 0;
export const kapanisEksikleri = (veri: Pick<KmVerisi, 'belge'>, c: Dof): string[] => denetimDofuEksikleri(c, ekVarMi(veri, c));

// Kapatan neyi kapattığını tek pencerede görür; eksik varken kapatma düğmesi yoktur.
export function DofKapat({ veri, yetki, c: canli, rapor, kapat }: { veri: KmVerisi; yetki: KmYetkisi; c: Dof; rapor: () => void; kapat: () => void }) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const [not, notYaz] = useState('');
  const [suruyor, suruyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  // Kapatan, pencerede gördüğü kaydı kapatır. Reddedilince pencere güncel kayda geçer; ikinci onay onu görerek verilir.
  const { kayit: c, yeni, al } = useAcilisKaydi(canli, { surumu: (x) => x._surum });
  if (hata !== null && !suruyor && yeni !== null) al(yeni);
  const eksikler = kapanisEksikleri(veri, c);
  const gonder = async () => {
    suruyorYaz(true);
    hataYaz(null);
    try {
      await komut.denetimDofuKapat(c, not.trim() === '' ? null : not.trim());
      bildir('tamam', `${c.no ?? 'DÖF'} kapatıldı`);
      kapat();
    } catch (e) {
      // Not yazmak için aşağı inen kişi üstteki bandı görmez; hata bildirimle de söylenir.
      const ileti = hataIletisi(e, 'DÖF kapatılamadı.');
      hataYaz(ileti);
      bildir('hata', ileti);
      suruyorYaz(false);
    }
  };
  const alan = (ad: string, deger: string | undefined) => <div className="tc-km3-kaynak-tam"><dt>{ad}</dt><dd className="tc-km3-uzun">{deger?.trim() ? deger : 'Yazılmamış'}</dd></div>;
  return (
    <Pencere
      acik kapat={kapat} baslik={`${c.no ?? 'DÖF'} ${eksikler.length > 0 ? 'henüz kapatılamaz' : 'kapatılsın mı?'}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={suruyor} data-ilk-odak>Vazgeç</Dugme>
          <Dugme simge="printer" onClick={rapor} disabled={suruyor}>Rapor</Dugme>
          {eksikler.length === 0 && <Dugme tur="birincil" simge="check" yukleniyor={suruyor} onClick={() => { void gonder(); }}>DÖF'ü kapat</Dugme>}
        </>
      )}
    >
      <div className="tc-km3-kapat">
        <Bant ton="uyari">{eksikler.length > 0 ? `Tamamlanacak: ${eksikler.join(', ')}.` : 'Kapanan kayıt değiştirilemez ve yeniden açılamaz.'}</Bant>
        {hata !== null && <Bant ton="hata" rol="alert">{hata}</Bant>}
        <p><b>{c.baslik}</b></p>
        <DenetimKaynagi c={c} />
        <dl className="tc-km3-kaynak" aria-label="Yapılanlar">
          <div><dt>Sorumlu</dt><dd>{c.sorumlu}</dd></div>
          <div><dt>Termin</dt><dd>{trd(c.termin)}</dd></div>
          <div><dt>8D</dt><dd>{`${String(c.adim ?? 0)} / 8 adım`}</dd></div>
          {alan('Kök neden', c.kokNeden)}
          {alan('Yapılan faaliyet', c.aksiyon)}
          {alan('Etkinlik', c.etkinlik)}
          {alan('Doğrulama kanıtı', c.etkinlikKanit?.trim() || (ekVarMi(veri, c) ? 'Ekte' : ''))}
        </dl>
        <Ekler veri={veri} yetki={yetki} kol="capa" kimlik={c._id} no={c.no} />
        {eksikler.length === 0 && <CokSatir etiket="Not (isteğe bağlı)" maxLength={1000} value={not} onChange={(e) => { notYaz(e.target.value); }} />}
      </div>
    </Pencere>
  );
}
