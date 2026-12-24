import type { KartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import { Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import { KullanimListesi } from './KullanimListesi.tsx';
import './malzeme-sayfasi.css';

export interface BirimKilidi { kod: string; eski: string; yeni: string; kullanim: KartKullanimAyrintisi }

// 4946: kullanılan kartın stok birimi değişmez. Kart düzenlenirken birim tek düğmeyle geri alınır, öteki değişiklikler taslakta kalır;
// talep onayında (`geriAl` yok) yalnız neden ve yol gösterilir.
export function BirimKilidiPenceresi({ kilit, kapat, geriAl, yeniKart }: {
  kilit: BirimKilidi | null; kapat: () => void; geriAl?: () => void; yeniKart?: () => void;
}) {
  return (
    <Pencere
      acik={kilit !== null}
      kapat={kapat}
      baslik="Stok birimi değiştirilemez"
      alt={(
        <>
          {yeniKart && <Dugme simge="plus" onClick={yeniKart}>Yeni kart aç</Dugme>}
          {geriAl ? <Dugme tur="birincil" onClick={geriAl} data-ilk-odak>Birimi geri al</Dugme> : <Dugme onClick={kapat} data-ilk-odak>Tamam</Dugme>}
        </>
      )}
    >
      {kilit !== null && (
        <div className="tc-ms-birim-kilidi">
          <p>{`${kilit.kod} kartının birimi "${kilit.eski}" yerine ${kilit.yeni === '' ? 'boş' : `"${kilit.yeni}"`} yapılamaz: kart kullanılıyor ve miktarlar yeni birime çevrilmez.`}</p>
          <p>Doğru birimle yeni kart açın, eldeki stoğu yeni karta geçirin, bu kartı pasife alın.</p>
          <KullanimListesi kullanim={kilit.kullanim} />
          <p>
            {geriAl
              ? 'Birimi geri alırsanız öteki değişiklikler kalır, yeniden kaydedebilirsiniz. Yeni kart bu kartın kayıtlı hâlinden kopyalanır; buradaki değişiklikler geçmez, stok birimini yeni kartta seçin.'
              : 'Talebi reddedin; öteki değişiklikler gerekiyorsa gönderen birimi değiştirmeden yeniden göndersin.'}
          </p>
        </div>
      )}
    </Pencere>
  );
}
