import { FIRMADA_MUAYENE_YERI, MUAYENE_BELGE_ADLARI, MUAYENE_BELGE_EN_COK, MUAYENE_HABER_EN_COK_GUN, MUAYENE_YAPAN_ADLARI, MUAYENE_YAPANLAR, MUAYENE_YERI_ADLARI, type MuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import { IsaretKutusu } from '../../../../ortak/arayuz/index.ts';
import { adimGuncelle, adimOnculleri, disKontrolMu, fasonMu, muayeneTanimi, muayeneYeriYaz, sirali, type Adim } from './kurallar.ts';
import { Bolme, fasonAdi, SayiAlani, SecimAlani, TERMIN_EN_COK_GUN, type RotaEkrani } from './ortak.tsx';

// 5526: kaynağında muayene işaretli operasyonun yeri ve tanımı. Bizde olan istasyonda yapılır; firmada olan, önündeki fasonun yanında yapılır.
export function MuayeneYeri({ r, s, a, duzen }: { r: RotaEkrani; s: { urunId: string }; a: Adim; duzen: boolean }) {
  const op = r.duzen.h.op.get(a.opId);
  const t = muayeneTanimi(a, op);
  const liste = sirali(r.duzen.adimlar(s.urunId));
  const i = liste.findIndex((x) => x.id === a.id);
  const onculler = adimOnculleri(liste)[i] ?? (i > 0 && a.dep !== 'bagimsiz' ? liste.slice(i - 1, i) : []);
  const fason = onculler.length === 1 && fasonMu(onculler[0]!) ? onculler[0]! : null;
  const dis = disKontrolMu(a);
  const degistir = (f: (x: Adim) => Adim, metin: string) => { r.duzen.degistir(s.urunId, (l) => adimGuncelle(l, a.id, f), metin); };
  const tanimYaz = (y: Partial<MuayeneTanimi>, metin: string) => { degistir((x) => ({ ...x, muayene: { ...muayeneTanimi(x, op), ...y } }), metin); };
  const belgeler = [...new Set([...(op?.belgeler ?? []), ...MUAYENE_BELGE_ADLARI, ...t.belgeler])];
  return (
    <Bolme baslik="Nerede muayene edilir" ek="tc-rr1-depbox">
      <div className="tc-rr1-depsel tc-rr1-depsel-2" data-parca="muayene-yeri">
        <button type="button" className={`tc-rr1-depb${t.yer === 'bizde' ? ' tc-rr1-on' : ''}`} aria-pressed={t.yer === 'bizde'} disabled={!duzen}
          onClick={() => { if (t.yer !== 'bizde') degistir((x) => muayeneYeriYaz(x, op, 'bizde'), 'Muayene bizde'); }}><b>{MUAYENE_YERI_ADLARI.bizde}</b></button>
        <button type="button" className={`tc-rr1-depb${t.yer === 'firmada' ? ' tc-rr1-on' : ''}`} aria-pressed={t.yer === 'firmada'} disabled={!duzen || (fason === null && t.yer !== 'firmada')}
          onClick={() => { if (t.yer !== 'firmada') degistir((x) => muayeneYeriYaz(x, op, 'firmada'), 'Muayene firmada'); }}><b>{MUAYENE_YERI_ADLARI.firmada}</b></button>
      </div>
      {fason === null && <p className="tc-rr1-ipucu">{FIRMADA_MUAYENE_YERI}{t.yer === 'firmada' && ' Adımı fasonun ardına alın ya da "Bizde" seçin.'}</p>}
      {t.yer === null && fasonMu(a) && <p className="tc-rr1-warnbox" role="status">Adım fasonda kayıtlı. Muayenenin yerini seçince fason kaydı kalkar.</p>}
      {t.yer === 'bizde' && <p className="tc-rr1-ipucu">Muayene bizde, seçilen istasyonda yapılır. Terminalde Bitir yoktur; adım kalite kararıyla kapanır.</p>}
      {t.yer === 'firmada' && fason !== null && (
        <p className="tc-rr1-ipucu">
          Muayene {fason.fasonId === null ? 'fason firmada' : <b>{fasonAdi(r.duzen.durum.fasonFirms, fason.fasonId)}</b>} yerinde yapılır; parça taşınmaz, muayene eden oraya gider. Kabul edilmeden parça
          dönmez, sonraki adıma geçmez.
        </p>
      )}
      <p className="tc-rr1-ipucu">Parça muayene için başka firmaya gönderilecekse bu operasyonu değil, Fason türü &quot;Dış muayene&quot; olan operasyonu kullanın.</p>
      <div className="tc-rr1-ig">
        <SecimAlani etiket="Muayeneyi kim yapar" deger={t.yapan ?? ''} kapali={!duzen} {...(t.yapan === null ? { bos: 'Seçilmedi' } : {})}
          secenekler={MUAYENE_YAPANLAR.map((y) => ({ deger: y, baslik: MUAYENE_YAPAN_ADLARI[y] }))}
          yaz={(v) => { const y = MUAYENE_YAPANLAR.find((x) => x === v); if (y) tanimYaz({ yapan: y }, `Muayeneyi yapan: ${MUAYENE_YAPAN_ADLARI[y]}`); }} />
        {dis && (
          <SayiAlani etiket="Muayene süresi (gün)" deger={a.terminGun} kapali={!duzen} yerTutucu="gün" enCok={TERMIN_EN_COK_GUN} tamSayi pozitif
            yaz={(v) => { degistir((x) => ({ ...x, terminGun: v }), 'Muayene süresi değişti'); }} />
        )}
        <SayiAlani etiket="Kaç gün önce haber verilir" deger={t.haberGun} kapali={!duzen} yerTutucu="gün" enCok={MUAYENE_HABER_EN_COK_GUN} tamSayi
          yaz={(v) => { tanimYaz({ haberGun: v }, 'Haber günü değişti'); }} />
        <fieldset className="tc-rr1-genis tc-rr1-mua-belgeler">
          <legend>İstenen belgeler</legend>
          {belgeler.map((b) => (
            <IsaretKutusu key={b} etiket={b} checked={t.belgeler.includes(b)} disabled={!duzen || (!t.belgeler.includes(b) && t.belgeler.length >= MUAYENE_BELGE_EN_COK)}
              onChange={(e) => { tanimYaz({ belgeler: e.target.checked ? [...t.belgeler, b] : t.belgeler.filter((x) => x !== b) }, 'İstenen belgeler değişti'); }} />
          ))}
        </fieldset>
        <p className="tc-rr1-ipucu tc-rr1-genis">
          Karar Kalite Merkezi&apos;nde verilir; {t.belgeler.length > 0 ? 'işaretli belgeler yüklenmeden parça kabul edilmez.' : 'belge istenmiyor.'}
        </p>
      </div>
    </Bolme>
  );
}
