import type { ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';

// Biçim sunucunun cevabından (proses.test.ts); örnek veri uydurmadır.
export const ORNEK_PARCA: ProsesParcaCevabi = {
  malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' },
  parcaRevizyonu: 'C',
  rota: { revizyon: 'B', acikTaslak: false },
  halkalar: [
    { anahtar: 'cizim', durum: 'tamam', ozet: 'Rev C alındı', sahip: 'Kalite Merkezi', yol: '/kalite-merkezi/parcalar' },
    { anahtar: 'rota', durum: 'tamam', ozet: 'Rev B yürürlükte · 2 op', sahip: 'Reçete ve Rota', yol: '/recete-rota/schema' },
    { anahtar: 'nc', durum: 'eksik', ozet: '1 program · 1 onaysız', sahip: 'Proses', yol: null },
    { anahtar: 'takim', durum: 'tamam', ozet: '2 takım satırı', sahip: 'Proses', yol: null },
    { anahtar: 'baglama', durum: 'tamam', ozet: '1 aparat satırı', sahip: 'Proses', yol: null },
    { anahtar: 'kurulum', durum: 'kaynak-yok', ozet: null, sahip: 'CNC Kurulum', yol: null },
    { anahtar: 'kontrol', durum: 'eksik', ozet: '4 karakteristik · numune planı yok: OP 20', sahip: 'Kalite Merkezi', yol: '/kalite-merkezi/parcalar' },
    { anahtar: 'ilk-parca', durum: 'gerekmez', ozet: 'Açık emir yok', sahip: 'Kalite Merkezi', yol: '/kalite-merkezi' },
  ],
  operasyonlar: [
    { operasyonId: 1, opNo: 10, ad: 'Torna', fason: false, tezgah: 'ORN-T1', ayarSuresiDk: '30.00', birimSureDk: '6.5000', gercek: { ortancaDk: '7.2', n: 4 }, karakteristik: 3, talimat: true, numunePlani: true, olusan: 3, kontrolEdilen: 2 },
    { operasyonId: 2, opNo: 20, ad: 'Freze', fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: '11.0000', gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 1 },
  ],
  revizyonlar: [{ kod: 'C', durum: 'yururlukte' }, { kod: 'B', durum: 'eski' }],
  seciliRevizyon: 'C',
  ncProgramlari: [{
    id: 41, operasyonId: 2, opNo: 20, operasyonDurumu: 'rotada', kalkanAdi: null, programKimligi: 'O4120', revizyonKodu: null, ad: 'ORN-1042-OP20', kontrol: 'heidenhain', makine: { id: 3, kod: 'ORN-F2' },
    camYazilimi: 'ORN-CAM', camDosyasi: 'ornek/op20.cam', sifirNoktasi: 'Üst yüzey merkezi', cevrimSuresiDk: '11.70', durum: 'taslak',
    aciklama: null, surum: 4, guncelleme: '2026-11-27T08:00:00.000Z', onay: null, onaylayan: null,
    takimlar: [
      { tNo: 'T1', kart: { id: 81, kod: 'ORN-TK-10', ad: 'Parmak freze Ø10' }, tutucu: 'SK40', cikintiMm: '35.00', islem: 'Kaba' },
      { tNo: 'T7', kart: { id: 82, kod: 'ORN-TK-M8', ad: null }, tutucu: null, cikintiMm: null, islem: 'Kılavuz' },
    ],
    aparatlar: [{ kart: { id: 91, kod: 'ORN-APR-3', ad: 'Mengene' }, aciklama: 'Ağız 120 mm' }],
    genelYerine: true,
  }],
};
