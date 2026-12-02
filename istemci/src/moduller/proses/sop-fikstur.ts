import type { ParcaSopCevabi } from '#paylasilan/sozlesme/proses-sop.ts';

// Biçim sunucunun cevabından (sop.test.ts, 3957); örnek veri uydurmadır.
export const ORNEK_SOP: ParcaSopCevabi = {
  malzeme: {
    no: 7,
    kod: 'ORN-PRC-1042',
    ad: 'Gövde flanşı',
  },
  rota: {
    revizyon: 'A',
  },
  operasyonlar: [
    {
      opNo: 10,
      ad: 'Torna',
      fason: false,
      operasyonTipi: {
        id: 8,
        ad: 'CNC işleme',
      },
      kaynak: 'varsayilan',
      varsayilan: {
        id: 10,
        kod: 'TS-ORN',
        ad: 'CNC işleme: ilk parça',
      },
      talimat: {
        surum: 1,
        koken: {
          sablon: {
            id: 10,
            kod: 'TS-ORN',
            ad: 'CNC işleme: ilk parça',
          },
          surum: 1,
        }
      },
      taslak: null,
      adimlar: [
        {
          sira: 1,
          baslik: 'Programı doğrula',
          metin: 'ORN program',
          kontrol: 'onay',
          zorunlu: true,
          medyaSayisi: 0,
        },
        {
          sira: 2,
          baslik: 'Parçayı bağla',
          metin: null,
          kontrol: 'yok',
          zorunlu: false,
          medyaSayisi: 0,
        }
      ],
    },
    {
      opNo: 20,
      ad: 'Freze',
      fason: false,
      operasyonTipi: {
        id: 8,
        ad: 'CNC işleme',
      },
      kaynak: 'sablon',
      varsayilan: {
        id: 10,
        kod: 'TS-ORN',
        ad: 'CNC işleme: ilk parça',
      },
      talimat: null,
      taslak: {
        surum: 1,
      },
      adimlar: [
        {
          sira: 1,
          baslik: 'Programı doğrula',
          metin: 'ORN program',
          kontrol: 'onay',
          zorunlu: true,
          medyaSayisi: 0,
        },
        {
          sira: 2,
          baslik: 'Parçayı bağla',
          metin: null,
          kontrol: 'yok',
          zorunlu: false,
          medyaSayisi: 0,
        }
      ],
    },
    {
      opNo: 30,
      ad: 'Tesviye',
      fason: false,
      operasyonTipi: {
        id: 40,
        ad: 'Asitle dekapaj',
      },
      kaynak: 'elle',
      varsayilan: null,
      talimat: {
        surum: 1,
        koken: null,
      },
      taslak: null,
      adimlar: [
        {
          sira: 1,
          baslik: 'Elle yazılmış talimat',
          metin: 'Elle yazılmış talimat',
          kontrol: 'yok',
          zorunlu: false,
          medyaSayisi: 0,
        }
      ],
    },
    {
      opNo: 40,
      ad: 'Paket',
      fason: false,
      operasyonTipi: {
        id: 40,
        ad: 'Asitle dekapaj',
      },
      kaynak: 'yok',
      varsayilan: null,
      talimat: null,
      taslak: null,
      adimlar: [],
    }
  ],
};
