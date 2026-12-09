/* 공개판(곳간링크 별빛공부) 설정
   - 따님용 가족판(main 브랜치)과 달리, 공개판은 아직 자체 서버가 없어 가족 동기화를 끕니다.
     (가족판 서버는 자산관리 앱 Supabase를 빌려 쓰므로 공개판 손님 데이터를 넣지 않습니다.)
   - 서버가 정해지면 SYNC_CFG에 url/key를 넣으면 보호자 기능이 다시 켜집니다. */
window.APP_CFG = {
  edition: 'public',
  appName: '별빛공부',
  storeName: '곳간링크 별빛공부',
  /* 학년별 준비 상태: ready=true인 학년만 고를 수 있어요 */
  grades: [
    { g: 3, ready: false },
    { g: 4, ready: false },
    { g: 5, ready: true, term: '1학기' },
    { g: 6, ready: false }
  ]
};
window.SYNC_CFG = {};
