export interface BzReleaseItem {
  mmdd: string; // 'MM-DD'
  year: number;
  title: string;
  category: 'Single' | 'Album' | 'Mini Album' | 'Best Album';
}

export const BZ_RELEASES: readonly BzReleaseItem[] = [
  // 1月
  { mmdd: '01-14', year: 2015, title: '有頂天', category: 'Single' },
  { mmdd: '01-17', year: 1996, title: 'ミエナイチカラ 〜INVISIBLE ONE〜 / MOVE', category: 'Single' },
  { mmdd: '01-25', year: 2006, title: '衝動', category: 'Single' },
  // 2月
  { mmdd: '02-09', year: 1994, title: 'Don\'t Leave Me', category: 'Single' },
  { mmdd: '02-14', year: 2000, title: '今夜月の見える丘に', category: 'Single' },
  { mmdd: '02-21', year: 1990, title: 'BREAK THROUGH', category: 'Album' },
  { mmdd: '02-26', year: 1992, title: 'FRIENDS', category: 'Mini Album' },
  // 3月
  { mmdd: '03-02', year: 1994, title: 'The 7th Blues', category: 'Album' },
  { mmdd: '03-04', year: 2015, title: 'EPIC DAY', category: 'Album' },
  { mmdd: '03-05', year: 1997, title: 'FIREBALL', category: 'Single' },
  { mmdd: '03-06', year: 1996, title: 'Real Thing Shakes', category: 'Single' },
  { mmdd: '03-09', year: 2005, title: '愛のバクダン', category: 'Single' },
  { mmdd: '03-14', year: 2001, title: 'ultra soul', category: 'Single' },
  { mmdd: '03-26', year: 2003, title: 'IT\'S SHOWTIME!!', category: 'Single' },
  { mmdd: '03-27', year: 1991, title: 'LADY NAVIGATION', category: 'Single' },
  // 4月
  { mmdd: '04-06', year: 2005, title: 'THE CIRCLE', category: 'Album' },
  { mmdd: '04-12', year: 2006, title: 'ゆるぎないものひとつ', category: 'Single' },
  { mmdd: '04-16', year: 2008, title: 'BURN -フメツノフェイス-', category: 'Single' },
  // 5月
  { mmdd: '05-05', year: 2004, title: 'BANZAI', category: 'Single' },
  { mmdd: '05-15', year: 1996, title: 'Real Thing Shakes', category: 'Single' },
  { mmdd: '05-20', year: 1998, title: 'B\'z The Best "Pleasure"', category: 'Best Album' },
  { mmdd: '05-21', year: 1989, title: 'OFF THE LOCK', category: 'Album' },
  { mmdd: '05-24', year: 2000, title: 'May', category: 'Single' },
  { mmdd: '05-25', year: 1990, title: '太陽のKomachi Angel', category: 'Single' },
  { mmdd: '05-27', year: 1992, title: 'BLOWIN\'', category: 'Single' },
  { mmdd: '05-29', year: 2019, title: 'NEW LOVE', category: 'Album' },
  { mmdd: '05-31', year: 1995, title: 'ねがい', category: 'Single' },
  // 6月
  { mmdd: '06-01', year: 2011, title: 'Don\'t Wanna Lie', category: 'Single' },
  { mmdd: '06-02', year: 1993, title: '裸足の女神', category: 'Single' },
  { mmdd: '06-05', year: 2002, title: '熱き鼓動の果て', category: 'Single' },
  { mmdd: '06-07', year: 2006, title: 'SPLASH!', category: 'Single' },
  { mmdd: '06-10', year: 2015, title: 'RED', category: 'Single' },
  { mmdd: '06-12', year: 2013, title: 'B\'z The Best XXV 1988-1998', category: 'Best Album' },
  { mmdd: '06-12', year: 2013, title: 'B\'z The Best XXV 1999-2012', category: 'Best Album' },
  { mmdd: '06-13', year: 1990, title: 'Easy Come, Easy Go!', category: 'Single' },
  { mmdd: '06-14', year: 2017, title: '声明 / Still Alive', category: 'Single' },
  { mmdd: '06-18', year: 2008, title: 'B\'z The Best "ULTRA Pleasure"', category: 'Best Album' },
  { mmdd: '06-21', year: 1989, title: 'BAD COMMUNICATION', category: 'Mini Album' },
  { mmdd: '06-28', year: 2006, title: 'MONSTER', category: 'Album' },
  // 7月
  { mmdd: '07-03', year: 2002, title: 'GREEN', category: 'Album' },
  { mmdd: '07-07', year: 1995, title: 'love me, I love you', category: 'Single' },
  { mmdd: '07-08', year: 1998, title: 'HOME', category: 'Single' },
  { mmdd: '07-09', year: 1997, title: 'Calling', category: 'Single' },
  { mmdd: '07-12', year: 2000, title: 'juice', category: 'Single' },
  { mmdd: '07-12', year: 2023, title: 'STARS', category: 'Single' },
  { mmdd: '07-16', year: 2003, title: '野性のENERGY', category: 'Single' },
  { mmdd: '07-27', year: 2011, title: 'C\'mon', category: 'Album' },
  // 8月
  { mmdd: '08-05', year: 2009, title: 'イチブトゼンブ / DIVE', category: 'Single' },
  { mmdd: '08-08', year: 2001, title: 'GOLD', category: 'Single' },
  { mmdd: '08-10', year: 2005, title: 'OCEAN', category: 'Single' },
  { mmdd: '08-10', year: 2022, title: 'Highway X', category: 'Album' },
  // 9月
  { mmdd: '09-01', year: 2004, title: 'ARIGATO', category: 'Single' },
  { mmdd: '09-17', year: 2003, title: 'BIG MACHINE', category: 'Album' },
  { mmdd: '09-17', year: 2008, title: 'B\'z The Best "ULTRA Treasure"', category: 'Best Album' },
  { mmdd: '09-20', year: 1998, title: 'B\'z The Best "Treasure"', category: 'Best Album' },
  { mmdd: '09-21', year: 1988, title: 'だからその手を離して', category: 'Single' },
  { mmdd: '09-21', year: 1988, title: 'B\'z', category: 'Album' },
  { mmdd: '09-23', year: 1992, title: 'RUN', category: 'Album' },
  // 10月
  { mmdd: '10-03', year: 2007, title: 'SUPER LOVE SONG', category: 'Single' },
  { mmdd: '10-04', year: 2000, title: 'RING', category: 'Single' },
  { mmdd: '10-07', year: 1992, title: 'ZERO', category: 'Single' },
  { mmdd: '10-11', year: 1995, title: 'LOVE PHANTOM', category: 'Single' },
  { mmdd: '10-14', year: 2009, title: 'MY LONELY TOWN', category: 'Single' },
  { mmdd: '10-24', year: 1990, title: '愛しい人よGood Night...', category: 'Single' },
  { mmdd: '10-28', year: 1992, title: 'FRIENDS', category: 'Mini Album' },
  { mmdd: '10-30', year: 1991, title: 'ALONE', category: 'Single' },
  // 11月
  { mmdd: '11-07', year: 1990, title: 'RISKY', category: 'Album' },
  { mmdd: '11-18', year: 2009, title: 'MAGIC', category: 'Album' },
  { mmdd: '11-19', year: 1997, title: 'SURVIVE', category: 'Album' },
  { mmdd: '11-21', year: 1994, title: 'MOTEL', category: 'Single' },
  { mmdd: '11-22', year: 1995, title: 'LOOSE', category: 'Album' },
  { mmdd: '11-25', year: 1996, title: 'FRIENDS II', category: 'Mini Album' },
  { mmdd: '11-27', year: 1991, title: 'IN THE LIFE', category: 'Album' },
  { mmdd: '11-29', year: 2017, title: 'DINOSAUR', category: 'Album' },
  // 12月
  { mmdd: '12-05', year: 2007, title: 'ACTION', category: 'Album' },
  { mmdd: '12-06', year: 2000, title: 'ELEVEN', category: 'Album' },
  { mmdd: '12-08', year: 2021, title: 'FRIENDS III', category: 'Mini Album' },
  { mmdd: '12-11', year: 2002, title: 'The Ballads 〜Love & B\'z〜', category: 'Best Album' },
  { mmdd: '12-16', year: 1991, title: 'MARS', category: 'Mini Album' },
] as const;
