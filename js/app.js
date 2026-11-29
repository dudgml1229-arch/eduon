/* =========================================================
   EduON — AI 강사 업무 도우미
   모든 초안은 브라우저 안에서 규칙 기반으로 생성됩니다.
   (외부 API 호출 없음 · 입력값은 이 브라우저에만 저장)
   ========================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------
     유틸
     --------------------------------------------------------- */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function num(value, fallback, min, max) {
    var n = parseInt(String(value == null ? '' : value).replace(/[^0-9]/g, ''), 10);
    if (isNaN(n)) { return fallback; }
    if (min != null && n < min) { return min; }
    if (max != null && n > max) { return max; }
    return n;
  }

  /* ---------------------------------------------------------
     수업 시간 배분 — 합계가 반드시 입력한 총 시간과 일치한다
     --------------------------------------------------------- */
  var STAGE_SETS = {
    full: [
      { stage: '도입', w: 0.10, activity: '인사, 오늘의 목표와 완성 결과물 미리 보기, 일정 안내' },
      { stage: '워밍업', w: 0.10, activity: '{topic} 경험 나누기, 기기·준비물 점검, 궁금한 점 적기' },
      { stage: '개념 이해', w: 0.18, activity: '{topic}의 전체 흐름을 3단계로 설명, 꼭 필요한 기능만 정리' },
      { stage: '강사 시연', w: 0.16, activity: '큰 화면으로 처음부터 끝까지 한 번 시연, 천천히 2회 반복' },
      { stage: '실습 1', w: 0.20, activity: '안내를 따라가며 첫 결과물 만들기, 개별 순회 지도' },
      { stage: '실습 2', w: 0.16, activity: '결과물 다듬기(자막·음악·순서 조정), 서로 화면 보여 주기' },
      { stage: '마무리', w: 0.10, activity: '결과 공유, 질문 정리, 집에서 해 볼 한 가지 안내' }
    ],
    mid: [
      { stage: '도입', w: 0.12, activity: '인사, 목표와 완성 결과물 소개, 오늘 할 일 안내' },
      { stage: '개념 이해', w: 0.20, activity: '{topic}의 흐름 3단계 설명, 꼭 필요한 기능만 골라 소개' },
      { stage: '강사 시연', w: 0.18, activity: '처음부터 끝까지 1회 시연, 손이 느린 분을 위해 한 번 더 반복' },
      { stage: '실습 1', w: 0.24, activity: '안내를 따라 첫 결과물 완성하기, 개별 순회 지도' },
      { stage: '실습 2', w: 0.16, activity: '다듬기와 저장, 옆 사람과 화면 보며 확인' },
      { stage: '마무리', w: 0.10, activity: '결과 공유, 질문 정리, 다음 수업 예고' }
    ],
    short: [
      { stage: '도입', w: 0.15, activity: '인사, 오늘 만들 결과물 미리 보기' },
      { stage: '개념 이해', w: 0.22, activity: '{topic}의 흐름을 짧게 정리, 필요한 기능만 소개' },
      { stage: '강사 시연', w: 0.20, activity: '핵심 장면만 골라 시연' },
      { stage: '실습', w: 0.30, activity: '안내를 따라 결과물 만들기, 개별 지도' },
      { stage: '마무리', w: 0.13, activity: '결과 공유, 질문, 저장·보관 안내' }
    ]
  };

  /* 입력한 총 시간에 맞는 단계 구성을 고른다 */
  function pickStages(minutes) {
    if (minutes >= 80) { return STAGE_SETS.full; }
    if (minutes >= 50) { return STAGE_SETS.mid; }
    return STAGE_SETS.short;
  }

  /* 비중(weights)으로 나눈 뒤, 남는 분을 소수점이 큰 단계부터 1분씩 배분한다.
     => 배분 결과의 합계는 언제나 total 과 정확히 같다. */
  function allocateMinutes(total, stages) {
    var weights = stages.map(function (s) { return s.w; });
    var sumW = weights.reduce(function (a, b) { return a + b; }, 0);
    var raw = weights.map(function (w) { return (total * w) / sumW; });
    var base = raw.map(function (v) { return Math.floor(v); });
    var assigned = base.reduce(function (a, b) { return a + b; }, 0);
    var rest = total - assigned;

    var order = raw.map(function (v, i) { return { i: i, frac: v - Math.floor(v) }; })
      .sort(function (a, b) { return (b.frac - a.frac) || (a.i - b.i); });

    var k = 0;
    while (rest > 0 && order.length) {
      base[order[k % order.length].i] += 1;
      rest -= 1;
      k += 1;
    }
    return base;
  }

  /* 진행표 데이터: {stage, activity, minutes, from, to} */
  function buildSchedule(totalMinutes, topic) {
    var stages = pickStages(totalMinutes).map(function (s) {
      return {
        stage: s.stage,
        w: s.w,
        activity: s.activity.replace(/\{topic\}/g, topic || '오늘의 주제')
      };
    });
    var mins = allocateMinutes(totalMinutes, stages);
    var cursor = 0;
    return stages.map(function (s, i) {
      var item = {
        stage: s.stage,
        activity: s.activity,
        minutes: mins[i],
        from: cursor,
        to: cursor + mins[i]
      };
      cursor += mins[i];
      return item;
    });
  }

  function scheduleHtml(rows, totalMinutes) {
    var body = rows.map(function (r) {
      return '<tr>' +
        '<td class="stage">' + esc(r.stage) + '</td>' +
        '<td>' + esc(r.activity) + '</td>' +
        '<td class="num">' + r.minutes + '분</td>' +
        '<td class="num">' + r.from + '~' + r.to + '분</td>' +
        '</tr>';
    }).join('');

    var sum = rows.reduce(function (a, r) { return a + r.minutes; }, 0);

    return '<div class="table-wrap">' +
      '<table class="schedule">' +
      '<caption>수업 시간 ' + totalMinutes + '분 기준 자동 배분</caption>' +
      '<thead><tr><th scope="col">단계</th><th scope="col">주요 활동</th><th scope="col">시간</th><th scope="col">진행 구간</th></tr></thead>' +
      '<tbody>' + body + '</tbody>' +
      '<tfoot><tr>' +
      '<td colspan="2">합계</td>' +
      '<td class="num total">' + sum + '분</td>' +
      '<td class="num">' + (sum === totalMinutes ? '입력 시간과 일치' : '확인 필요') + '</td>' +
      '</tr></tfoot>' +
      '</table></div>';
  }

  /* ---------------------------------------------------------
     대상 분석 — 문구를 조금 더 맞춤형으로
     --------------------------------------------------------- */
  function audienceProfile(audience) {
    var a = String(audience || '');
    var profile = { label: a || '성인 학습자', people: null, tips: [], pace: '보통' };

    var peopleMatch = a.match(/(\d{1,3})\s*(명|인|분)/);
    if (peopleMatch) { profile.people = parseInt(peopleMatch[1], 10); }

    if (/시니어|어르신|노인|장년|중장년|실버/.test(a)) {
      profile.tips.push('글씨와 화면을 크게, 한 단계씩 천천히 안내합니다.');
      profile.tips.push('시연은 두 번, 그 사이에 손 속도를 따라올 시간을 충분히 둡니다.');
      profile.tips.push('옆자리끼리 서로 돕는 짝 활동을 넣으면 진행이 안정됩니다.');
      profile.pace = '천천히';
    }
    if (/초등|어린이|아동|초등학생/.test(a)) {
      profile.tips.push('설명은 3분을 넘기지 않고 바로 손으로 해 보게 합니다.');
      profile.tips.push('결과물을 크게 칭찬하고, 발표 시간을 따로 둡니다.');
      profile.pace = '빠르게';
    }
    if (/교사|선생님|강사|교원|직원|공무원/.test(a)) {
      profile.tips.push('현장에 바로 적용할 수 있는 예시를 중심으로 구성합니다.');
      profile.tips.push('업무 자동화 관점의 활용 팁을 마지막에 정리해 드립니다.');
      profile.pace = '보통';
    }
    if (/초보|입문|처음|왕초보/.test(a)) {
      profile.tips.push('용어는 한글 위주로, 영문 메뉴는 화면 위치로 설명합니다.');
      profile.tips.push('모든 단계마다 "여기까지 되셨나요?" 확인을 넣습니다.');
    }
    if (/고령|청각|시력/.test(a)) {
      profile.tips.push('음성 안내와 큰 화면 자료를 함께 준비합니다.');
    }
    if (!profile.tips.length) {
      profile.tips.push('참여자 수준을 첫 5분 안에 확인하고 속도를 조정합니다.');
      profile.tips.push('완성 결과물을 눈으로 먼저 보여 주어 목표를 분명히 합니다.');
    }
    return profile;
  }

  function objectives(topic) {
    var t = topic || '오늘의 주제';
    return [
      t + '의 전체 흐름을 3단계로 설명할 수 있다.',
      '안내에 따라 ' + t + '을(를) 스스로 한 번 완성할 수 있다.',
      '완성한 결과물을 1분 안에 옆 사람에게 소개할 수 있다.'
    ];
  }

  function materials(audience, topic) {
    var p = audienceProfile(audience);
    var list = [
      '강사용 노트북과 빔프로젝터(또는 큰 모니터)',
      '수강생용 기기와 충전 상태 확인 (참여 인원 + 여유 2대)',
      '출력한 실습 안내서와 필기구',
      '와이파이 정보와 접속 확인, 필요 시 모바일 핫스팟',
      topic ? '예시 자료(완성본) 1개 — ' + topic : '예시 자료(완성본) 1개'
    ];
    if (p.people) {
      list.push('좌석표 ' + p.people + '명 기준 배치, 콘센트 위치 확인');
    }
    return list;
  }

  /* ---------------------------------------------------------
     화면 1 — 강의안·계획서
     --------------------------------------------------------- */
  function buildPlan(d) {
    var minutes = num(d.minutes, 90, 10, 480);
    var rows = buildSchedule(minutes, d.topic);
    var profile = audienceProfile(d.audience);
    var sum = rows.reduce(function (a, r) { return a + r.minutes; }, 0);

    var goalsExtra = String(d.goals || '').trim();
    var obj = objectives(d.topic);
    if (goalsExtra) { obj.push('요청 사항 반영: ' + goalsExtra); }

    var tipList = profile.tips.slice();
    tipList.push('시간이 밀리면 "' + rows[rows.length - 3].stage + '"을(를) 5분 줄이고 마무리는 지킵니다.');

    var html = '' +
      '<article class="doc">' +
        '<div class="doc-head">' +
          '<div>' +
            '<h3>강의계획서</h3>' +
            '<p class="doc-meta">EduON 초안 · 수업 시간 ' + minutes + '분 · 진행표 합계 ' + sum + '분</p>' +
          '</div>' +
          '<div class="doc-tools">' +
            '<button class="btn-mini" type="button" data-copy>전체 복사</button>' +
            '<button class="btn-mini" type="button" data-print>인쇄</button>' +
          '</div>' +
        '</div>' +

        '<h4>1. 강의 개요</h4>' +
        '<dl class="kv">' +
          '<dt>강의명</dt><dd>' + esc(d.topic || '(주제 미입력)') + '</dd>' +
          '<dt>교육 대상</dt><dd>' + esc(profile.label) + '</dd>' +
          '<dt>수업 시간</dt><dd>' + minutes + '분 (진행표 합계 ' + sum + '분)</dd>' +
          '<dt>난이도</dt><dd>' + esc(d.level || '초급') + '</dd>' +
          '<dt>진행 속도</dt><dd>' + esc(profile.pace) + ' 진행</dd>' +
        '</dl>' +

        '<h4>2. 학습 목표</h4>' +
        '<ol>' + obj.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ol>' +

        '<h4>3. 시간 진행표</h4>' +
        scheduleHtml(rows, minutes) +

        '<h4>4. 준비물</h4>' +
        '<ul>' + materials(d.audience, d.topic).map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' +

        '<h4>5. 확인·평가</h4>' +
        '<ul>' +
          '<li>중간 확인: 실습 1이 끝난 시점에 ' + (profile.people ? Math.max(1, Math.round(profile.people * 0.7)) : 10) + '명 이상이 첫 결과물을 저장했는지 확인합니다.</li>' +
          '<li>최종 확인: 완성 결과물을 화면으로 보여 주고 한 줄 소감을 말하게 합니다.</li>' +
          '<li>미완성자: 짝 도우미와 함께 마무리 단계만 다시 실행하도록 안내합니다.</li>' +
        '</ul>' +

        '<h4>6. 강사 유의점</h4>' +
        '<ul>' + tipList.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
      '</article>';

    return html;
  }

  /* ---------------------------------------------------------
     화면 2 — PPT 내용
     --------------------------------------------------------- */
  function buildPpt(d) {
    var count = num(d.slides, 10, 5, 30);
    var topic = d.topic || '오늘의 주제';
    var audience = audienceProfile(d.audience).label;
    var keywords = String(d.keywords || '').split(/[,·\/]/).map(function (k) { return k.trim(); }).filter(Boolean);

    var pool = [
      { t: topic + ' — 오늘의 수업', b: '한 줄 소개와 오늘 만들 결과물 화면을 크게 보여 주기', n: '표지: 수업명, 강사명, 날짜' },
      { t: '오늘 배우면 할 수 있는 것', b: '학습 목표 3가지를 짧게, "수업이 끝나면 이렇게 됩니다" 형태로', n: '완성 예시 화면 1장' },
      { t: '시작 전 준비', b: '기기, 앱 설치 여부, 저장 공간, 와이파이를 확인합니다.', n: '체크 표시로 하나씩 확인' },
      { t: topic + ' 전체 흐름 3단계', b: '① 준비 ② 만들기 ③ 다듬기 — 세 단어로 기억하게 합니다.', n: '도식 3칸' },
      { t: '꼭 알아야 할 기능 3가지', b: keywords.length ? keywords.join(', ') + ' — 이 세 가지만 쓰면 완성됩니다.' : '오늘 쓸 기능은 딱 3가지입니다. 나머지는 잊어도 됩니다.', n: '아이콘 3개' },
      { t: '따라 하기 1 — 첫 화면 열기', b: '화면 위치를 말로 설명하기보다 손가락 위치로 보여 줍니다.', n: '캡처 1장, 빨간 박스 표시' },
      { t: '따라 하기 2 — 재료 고르기', b: '무엇을 넣을지 먼저 정하게 하고 90초만 시간을 줍니다.', n: '예시 2개 비교' },
      { t: '따라 하기 3 — 만들고 저장', b: '저장 버튼 위치를 크게 표시합니다. 저장 실수로 시간을 잃지 않게 합니다.', n: '저장 위치 강조' },
      { t: '자주 하는 실수 TOP 3', b: '음량 꺼짐, 가로/세로 화면, 저장 위치 — 세 가지만 짚습니다.', n: 'X 표시 3개' },
      { t: '다듬어 보기', b: '자막·순서·음악 중 하나만 골라 바꿔 봅니다.', n: '전후 비교' },
      { t: '결과 나누기', b: '옆 사람에게 30초 소개, 잘 된 점 한 가지 말해 주기', n: '2인 활동' },
      { t: '오늘 정리와 다음 시간', b: '핵심 3단어 복습, 집에서 해 볼 한 가지 안내', n: '마무리 카드' }
    ];

    var slides = pool.slice(0, 1);
    var middleNeeded = count - 2;
    var middlePool = pool.slice(1, pool.length - 1);
    if (middleNeeded > 0) {
      var step = middlePool.length / middleNeeded;
      for (var i = 0; i < middleNeeded; i += 1) {
        slides.push(middlePool[Math.min(middlePool.length - 1, Math.floor(i * step))]);
      }
    }
    slides.push(pool[pool.length - 1]);

    var slideHtml = slides.map(function (s, i) {
      return '<li class="slide-item">' +
        '<span class="slide-no">' + (i + 1) + '</span>' +
        '<div>' +
          '<h5>' + esc(s.t) + '</h5>' +
          '<p>' + esc(s.b) + '</p>' +
          '<p class="slide-detail">화면 구성: ' + esc(s.n) + '</p>' +
        '</div>' +
      '</li>';
    }).join('');

    return '' +
      '<article class="doc">' +
        '<div class="doc-head">' +
          '<div>' +
            '<h3>슬라이드 구성안</h3>' +
            '<p class="doc-meta">EduON 초안 · 총 ' + slides.length + '장 · 대상 ' + esc(audience) + '</p>' +
          '</div>' +
          '<div class="doc-tools">' +
            '<button class="btn-mini" type="button" data-copy>전체 복사</button>' +
            '<button class="btn-mini" type="button" data-print>인쇄</button>' +
          '</div>' +
        '</div>' +
        '<h4>슬라이드별 제목과 말할 내용</h4>' +
        '<ul class="slide-list">' + slideHtml + '</ul>' +
        '<h4>만들 때 팁</h4>' +
        '<ul>' +
          '<li>한 장에 한 가지 메시지만 담고, 글자는 20자 안쪽으로 줄입니다.</li>' +
          '<li>글씨는 최소 24pt, 스마트폰 화면은 잘라서 크게 보여 줍니다.</li>' +
          (keywords.length ? '<li>핵심 키워드(' + esc(keywords.join(', ')) + ')는 슬라이드마다 한 번씩 반복해 기억을 돕습니다.</li>' : '<li>핵심 단어는 슬라이드마다 한 번씩 반복해 기억을 돕습니다.</li>') +
          '<li>시연 슬라이드는 캡처보다 실제 화면 전환이 이해가 빠릅니다.</li>' +
        '</ul>' +
      '</article>';
  }

  /* ---------------------------------------------------------
     화면 3 — 실습자료
     --------------------------------------------------------- */
  function buildPractice(d) {
    var steps = num(d.steps, 6, 3, 12);
    var topic = d.topic || '오늘의 주제';
    var device = String(d.device || '').trim() || '수강생 스마트폰';
    var profile = audienceProfile(d.audience);

    var templates = [
      { a: '기기에서 필요한 앱을 열고 로그인 상태를 확인합니다.', c: '앱이 열리고 내 계정이 보이면 통과' },
      { a: '오늘 만들 결과물의 완성 예시를 1분간 봅니다.', c: '"이렇게 만들 거예요"라고 말할 수 있으면 통과' },
      { a: '재료(사진·영상·자료)를 3~5개 골라 한 폴더에 모읍니다.', c: '고른 재료 수를 셀 수 있으면 통과' },
      { a: '새 프로젝트(작업)를 만들고 이름을 정합니다.', c: '내 이름이 들어간 파일명이 보이면 통과' },
      { a: '고른 재료를 순서대로 넣습니다.', c: '미리보기에서 재료가 보이면 통과' },
      { a: '길이를 조정합니다(너무 길면 잘라 내기).', c: '전체 길이가 목표 시간 안에 들어오면 통과' },
      { a: '글자(자막)를 넣고 크기와 위치를 조정합니다.', c: '글자가 잘리지 않고 읽히면 통과' },
      { a: '음악이나 효과음을 넣습니다.', c: '소리가 나는 것을 확인하면 통과' },
      { a: '완성본을 미리 보기로 처음부터 끝까지 봅니다.', c: '끊김·무음 구간이 없으면 통과' },
      { a: '기기에 저장하고 파일 이름을 확인합니다.', c: '저장 완료 표시가 보이면 통과' },
      { a: '옆 사람과 결과물을 바꿔 보고 잘 된 점 한 가지를 말합니다.', c: '칭찬 한 마디를 했으면 통과' },
      { a: '다음 시간에 해 볼 한 가지를 메모합니다.', c: '메모가 있으면 통과' }
    ];

    var stepHtml = templates.slice(0, steps).map(function (s, i) {
      return '<li class="slide-item">' +
        '<span class="slide-no">' + (i + 1) + '</span>' +
        '<div>' +
          '<h5>' + esc(s.a) + '</h5>' +
          '<p class="slide-detail">확인: ' + esc(s.c) + '</p>' +
        '</div>' +
      '</li>';
    }).join('');

    var checks = [
      '기기 충전과 저장 공간을 미리 확인했다',
      '와이파이 또는 핫스팟이 연결된다',
      '예시 완성본을 화면으로 보여 줄 준비가 됐다',
      '따라 하기 안내서를 인원수만큼 출력했다',
      '중간에 멈춰 확인할 지점(2~3곳)을 정해 두었다',
      '완성하지 못한 사람을 위한 최소 마무리 순서를 정해 두었다'
    ];

    return '' +
      '<article class="doc">' +
        '<div class="doc-head">' +
          '<div>' +
            '<h3>실습 안내서</h3>' +
            '<p class="doc-meta">EduON 초안 · ' + steps + '단계 · 기기: ' + esc(device) + '</p>' +
          '</div>' +
          '<div class="doc-tools">' +
            '<button class="btn-mini" type="button" data-copy>전체 복사</button>' +
            '<button class="btn-mini" type="button" data-print>인쇄</button>' +
          '</div>' +
        '</div>' +
        '<h4>실습 목표</h4>' +
        '<p>' + esc(topic) + '을(를) ' + esc(device) + '(으)로 직접 한 번 완성합니다. 막히면 멈추지 말고 옆 사람이나 강사에게 손을 들어 알려 주세요.</p>' +
        '<h4>단계별 따라 하기</h4>' +
        '<ul class="slide-list">' + stepHtml + '</ul>' +
        '<h4>수강생 체크리스트</h4>' +
        '<ul class="check-list">' + checks.map(function (c) {
          return '<li><span class="box" aria-hidden="true"></span><span>' + esc(c) + '</span></li>';
        }).join('') + '</ul>' +
        '<h4>진행 팁</h4>' +
        '<ul>' + profile.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
          '<li>손이 멈춘 사람 2명이 보이면 전체를 멈추고 함께 다시 합니다.</li>' +
        '</ul>' +
      '</article>';
  }

  /* ---------------------------------------------------------
     화면 4 — 기관 출강 준비
     --------------------------------------------------------- */
  function buildOutreach(d) {
    var org = String(d.org || '').trim() || '(기관명 미입력)';
    var date = String(d.date || '').trim() || '(일시 미입력)';
    var people = num(d.people, 15, 1, 300);
    var topic = String(d.topic || '').trim() || '오늘의 주제';
    var request = String(d.request || '').trim();

    var checklist = [
      { t: 'D-7', a: '기관 담당자에게 대상·인원·시간·장소 최종 확인, 요청 사항 정리' },
      { t: 'D-7', a: '강의계획서와 슬라이드 초안 발송, 준비물(프로젝터·와이파이·연장선) 요청' },
      { t: 'D-3', a: '실습 기기 대수 확인 (' + people + '명 기준, 여유 2대), 대여 필요 여부 결정' },
      { t: 'D-3', a: '안내서·체크리스트 인쇄, 명찰·좌석표 준비' },
      { t: 'D-1', a: '자료 최종 점검, 예시 완성본 재생 확인, 백업 파일 2개(USB·클라우드) 준비' },
      { t: 'D-1', a: '이동 경로와 소요 시간 확인, 도착 목표 시각 정하기 (수업 30분 전)' },
      { t: '당일', a: '도착 후 기기 연결·화면·소리 테스트, 와이파이 접속 확인' },
      { t: '당일', a: '담당자에게 인사, 진행 방식과 촬영·녹음 가능 여부 확인' },
      { t: '당일', a: '수업 후 만족도 설문 회수, 다음 강의 제안 한 줄 전달' }
    ];

    var mail = [
      '안녕하세요, ' + org + ' 담당자님.',
      'AI 강사 ' + '(' + '강사명' + ')' + '입니다. ' + date + ' 수업 준비 관련하여 안내드립니다.',
      '',
      '· 수업명: ' + topic,
      '· 대상/인원: ' + people + '명',
      '· 수업 시간: 입력하신 일정 기준 (시간표 첨부)',
      '',
      '현장 준비 요청 사항',
      '1) 빔프로젝터와 HDMI 케이블, 강사 노트북 연결 가능 여부',
      '2) 수강생 와이파이 접속 정보(비밀번호 포함)',
      '3) 콘센트 위치 또는 연장선 2개',
      '4) 수강생 좌석 배치도와 참여자 연령대',
      request ? '5) 추가 요청: ' + request : '5) 그 밖에 미리 알려 주실 사항',
      '',
      '수업 30분 전에 도착해 기기 점검을 진행하겠습니다.',
      '첨부: 강의계획서, 실습 안내서',
      '',
      '감사합니다.',
      '드림'
    ].join('\n');

    return '' +
      '<article class="doc">' +
        '<div class="doc-head">' +
          '<div>' +
            '<h3>출강 준비 체크리스트</h3>' +
            '<p class="doc-meta">EduON 초안 · ' + esc(org) + ' · ' + esc(date) + ' · ' + people + '명</p>' +
          '</div>' +
          '<div class="doc-tools">' +
            '<button class="btn-mini" type="button" data-copy>전체 복사</button>' +
            '<button class="btn-mini" type="button" data-print>인쇄</button>' +
          '</div>' +
        '</div>' +
        '<h4>일정별 준비 목록</h4>' +
        '<div class="table-wrap">' +
          '<table class="schedule">' +
          '<thead><tr><th scope="col">시점</th><th scope="col">할 일</th></tr></thead>' +
          '<tbody>' + checklist.map(function (c) {
            return '<tr><td class="num">' + esc(c.t) + '</td><td>' + esc(c.a) + '</td></tr>';
          }).join('') + '</tbody>' +
          '</table>' +
        '</div>' +
        '<h4>담당자 안내 메일 초안</h4>' +
        '<pre class="mail-body">' + esc(mail) + '</pre>' +
        '<h4>현장에서 다시 확인할 4가지</h4>' +
        '<ul class="check-list">' +
          '<li><span class="box" aria-hidden="true"></span><span>화면이 크게, 글자가 잘리지 않게 나오는가</span></li>' +
          '<li><span class="box" aria-hidden="true"></span><span>소리(영상 음량)가 강의실 뒤까지 들리는가</span></li>' +
          '<li><span class="box" aria-hidden="true"></span><span>수강생 절반 이상이 기기에 접속했는가</span></li>' +
          '<li><span class="box" aria-hidden="true"></span><span>중간 이탈 없이 마무리 시간이 남아 있는가</span></li>' +
        '</ul>' +
      '</article>';
  }

  /* ---------------------------------------------------------
     화면 5 — 수업 운영
     --------------------------------------------------------- */
  function buildOperation(d) {
    var topic = String(d.topic || '').trim() || '오늘의 수업';
    var people = num(d.people, 15, 1, 300);
    var minutes = num(d.minutes, 90, 10, 480);
    var helper = String(d.helper || '').trim();
    var rows = buildSchedule(minutes, topic);
    var sum = rows.reduce(function (a, r) { return a + r.minutes; }, 0);

    var attendance = '';
    for (var i = 1; i <= people; i += 1) {
      attendance += '<tr><td class="num">' + i + '</td><td></td><td></td><td></td><td></td></tr>';
    }

    var survey = [
      '오늘 수업 내용이 이해하기 쉬웠나요?',
      '설명 속도와 진행 방식이 적당했나요?',
      '실습 시간이 충분했나요?',
      '수업 후 혼자서 다시 해 볼 자신이 있나요?',
      '가장 도움이 된 부분과 아쉬웠던 점을 적어 주세요.'
    ];

    return '' +
      '<article class="doc">' +
        '<div class="doc-head">' +
          '<div>' +
            '<h3>수업 운영 자료</h3>' +
            '<p class="doc-meta">EduON 초안 · ' + esc(topic) + ' · ' + people + '명 · ' + minutes + '분</p>' +
          '</div>' +
          '<div class="doc-tools">' +
            '<button class="btn-mini" type="button" data-copy>전체 복사</button>' +
            '<button class="btn-mini" type="button" data-print>인쇄</button>' +
          '</div>' +
        '</div>' +
        '<h4>1. 시간 운영표 (합계 ' + sum + '분)</h4>' +
        scheduleHtml(rows, minutes) +
        '<h4>2. 역할 분담</h4>' +
        '<ul>' +
          '<li><strong>강사</strong> — 설명과 시연, 전체 진행 신호를 보냅니다.</li>' +
          '<li><strong>보조 인력</strong> — ' + (helper ? esc(helper) : '기관 도우미 1명') + ' · 느린 참여자 개별 지원, 기기·화면 문제 해결.</li>' +
          '<li><strong>멈춤 신호</strong> — 손을 들면 강사가 그 자리로 갑니다. 3분 이상 막히면 전체를 멈춥니다.</li>' +
        '</ul>' +
        '<h4>3. 출석 체크표</h4>' +
        '<div class="table-wrap">' +
          '<table class="schedule">' +
          '<thead><tr><th scope="col">번호</th><th scope="col">이름</th><th scope="col">서명</th><th scope="col">실습 완료</th><th scope="col">비고</th></tr></thead>' +
          '<tbody>' + attendance + '</tbody>' +
          '</table>' +
        '</div>' +
        '<h4>4. 만족도 설문 (5점 척도 + 주관식)</h4>' +
        '<ol>' + survey.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ol>' +
        '<h4>5. 진행 팁</h4>' +
        '<ul>' +
          '<li>시작 5분에 오늘의 결과물을 보여 주면 집중도가 확실히 올라갑니다.</li>' +
          '<li>실습 중에는 질문을 모아 두었다가 정해진 시점에 한 번에 답합니다.</li>' +
          '<li>종료 10분 전 알림을 하고, 저장·공유를 먼저 마치게 합니다.</li>' +
          '<li>수업 후 잘 된 사례 1개를 기록해 두면 다음 강의 자료가 됩니다.</li>' +
        '</ul>' +
      '</article>';
  }

  var BUILDERS = {
    plan: buildPlan,
    ppt: buildPpt,
    practice: buildPractice,
    outreach: buildOutreach,
    operation: buildOperation
  };

  /* ---------------------------------------------------------
     예시 데이터
     --------------------------------------------------------- */
  var EXAMPLES = {
    plan: {
      audience: '복지관 시니어 초보 15명',
      minutes: '90',
      level: '초급',
      topic: '스마트폰으로 1분 여행 영상 만들기',
      goals: '스마트폰 기본 조작부터 시작해 여행 사진 5장으로 1분 영상 완성하기'
    },
    ppt: {
      topic: '스마트폰으로 1분 여행 영상 만들기',
      audience: '복지관 시니어 초보 15명',
      slides: '10',
      keywords: '사진 고르기, 자막 넣기, 음악 넣기'
    },
    practice: {
      topic: '스마트폰으로 1분 여행 영상 만들기',
      audience: '복지관 시니어 초보 15명',
      steps: '6',
      device: '갤럭시 스마트폰, 무료 편집 앱'
    },
    outreach: {
      org: '노원구 시니어복지관',
      date: '12월 15일(월) 10:00~11:30',
      people: '15',
      topic: '스마트폰으로 1분 여행 영상 만들기',
      request: '빔프로젝터 사용 가능, 와이파이 제공, 참가자 절반은 스마트폰 영상 편집이 처음'
    },
    operation: {
      topic: '스마트폰으로 1분 여행 영상 만들기',
      people: '15',
      minutes: '90',
      helper: '보조강사 1명, 기관 직원 1명'
    }
  };

  /* ---------------------------------------------------------
     저장 (이 브라우저에만)
     --------------------------------------------------------- */
  var STORE_KEY = 'eduon.drafts.v1';

  function loadDrafts() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  function saveDrafts() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(drafts)); } catch (e) { /* 저장 불가 환경 무시 */ }
  }

  var drafts = loadDrafts();

  function formFields(form) {
    return $$('input[name], select[name], textarea[name]', form);
  }

  function fillForm(form, data) {
    formFields(form).forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(data, field.name)) {
        field.value = data[field.name];
      }
    });
    collect(form);
  }

  function collect(form) {
    var data = {};
    formFields(form).forEach(function (field) { data[field.name] = field.value; });
    drafts[form.getAttribute('data-form')] = data;
    saveDrafts();
    return data;
  }

  function restoreForm(form) {
    var saved = drafts[form.getAttribute('data-form')];
    if (!saved) { return; }
    formFields(form).forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(saved, field.name) && saved[field.name] != null) {
        field.value = saved[field.name];
      }
    });
  }

  /* ---------------------------------------------------------
     토스트 안내
     --------------------------------------------------------- */
  var toastEl = null;
  var toastTimer = null;

  function toast(message) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);

      var style = document.createElement('style');
      style.textContent =
        '.toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(14px);' +
        'background:linear-gradient(135deg,#0b3d6b,#061c34);color:#fff;padding:13px 22px;border-radius:12px;' +
        'font-size:15px;font-weight:600;border:1px solid rgba(195,214,234,.32);' +
        'box-shadow:0 14px 34px rgba(11,42,82,.32);opacity:0;transition:opacity .2s ease,transform .2s ease;' +
        'z-index:300;max-width:min(92vw,460px);text-align:center;line-height:1.5;}' +
        '.toast.is-visible{opacity:1;transform:translateX(-50%) translateY(0);}';
      document.head.appendChild(style);
    }
    toastEl.textContent = message;
    // 강제 리플로우 후 표시
    void toastEl.offsetWidth;
    toastEl.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 2800);
  }

  /* ---------------------------------------------------------
     라우팅 (해시 기반)
     --------------------------------------------------------- */
  var VIEWS = ['home', 'plan', 'ppt', 'practice', 'outreach', 'operation'];
  var current = 'home';
  var sidebar = null;
  var scrim = null;
  var menuToggle = null;

  function viewFromHash() {
    var raw = (window.location.hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
    return VIEWS.indexOf(raw) >= 0 ? raw : 'home';
  }

  function showView(name, opts) {
    var target = VIEWS.indexOf(name) >= 0 ? name : 'home';
    current = target;

    VIEWS.forEach(function (v) {
      var el = document.getElementById('view-' + v);
      if (el) { el.hidden = (v !== target); }
    });

    $$('.nav-item').forEach(function (btn) {
      var on = btn.getAttribute('data-view') === target;
      if (on) { btn.setAttribute('aria-current', 'true'); }
      else { btn.removeAttribute('aria-current'); }
    });

    document.title = (target === 'home' ? 'EduON | AI 강사 업무 도우미'
      : (($('.nav-item[data-view="' + target + '"] .nav-text') || {}).textContent || 'EduON') + ' | EduON');

    closeMenu();

    if (!opts || opts.scroll !== false) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    if (opts && opts.focus) {
      var anchor = document.getElementById(opts.focus);
      if (anchor) {
        anchor.setAttribute('tabindex', '-1');
        anchor.focus({ preventScroll: true });
      }
    }
  }

  function navigate(name) {
    var nextHash = '#/' + name;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash; // hashchange 핸들러가 화면을 바꾼다
    } else {
      showView(name);
    }
  }

  /* 모바일 드로어 */
  function openMenu() {
    if (!sidebar) { return; }
    sidebar.classList.add('is-open');
    if (scrim) { scrim.hidden = false; }
    if (menuToggle) { menuToggle.setAttribute('aria-expanded', 'true'); }
  }

  function closeMenu() {
    if (!sidebar) { return; }
    sidebar.classList.remove('is-open');
    if (scrim) { scrim.hidden = true; }
    if (menuToggle) { menuToggle.setAttribute('aria-expanded', 'false'); }
  }

  /* ---------------------------------------------------------
     초안 생성
     --------------------------------------------------------- */
  function renderResult(view, html) {
    var holder = $('[data-result="' + view + '"]');
    if (!holder) { return; }
    holder.innerHTML = html;
  }

  function validate(form, view) {
    var data = collect(form);
    var problems = [];
    var firstBad = null;

    var required = {
      plan: ['audience', 'minutes', 'topic'],
      ppt: ['topic', 'audience', 'slides'],
      practice: ['topic', 'audience', 'steps'],
      outreach: ['org', 'date', 'people', 'topic'],
      operation: ['topic', 'people', 'minutes']
    }[view] || [];

    formFields(form).forEach(function (f) { f.removeAttribute('aria-invalid'); });

    required.forEach(function (name) {
      var field = form.elements[name];
      if (!field) { return; }
      var value = String(field.value || '').trim();
      if (!value || (field.type === 'number' && !(parseInt(value, 10) > 0))) {
        field.setAttribute('aria-invalid', 'true');
        problems.push(field);
        if (!firstBad) { firstBad = field; }
      }
    });

    if (problems.length) {
      toast(problems.length + '개 항목을 먼저 채워 주세요.');
      if (firstBad) { firstBad.focus(); }
      return null;
    }
    return data;
  }

  function generate(view, form) {
    var data = validate(form, view);
    if (!data) { return; }
    var builder = BUILDERS[view];
    if (!builder) { return; }
    renderResult(view, builder(data));

    var holder = $('[data-result="' + view + '"]');
    if (holder && holder.firstElementChild) {
      holder.firstElementChild.setAttribute('tabindex', '-1');
    }
    // 결과로 부드럽게 이동 (좁은 화면에서 특히 유용)
    var panel = holder;
    if (panel && window.innerWidth <= 860) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /* ---------------------------------------------------------
     초기화
     --------------------------------------------------------- */
  function init() {
    sidebar = document.getElementById('sidebar');
    scrim = document.getElementById('scrim');
    menuToggle = document.getElementById('menuToggle');

    /* 폼 준비 */
    $$('form[data-form]').forEach(function (form) {
      var view = form.getAttribute('data-form');
      restoreForm(form);

      form.addEventListener('input', function () { collect(form); });
      form.addEventListener('change', function () { collect(form); });

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        generate(view, form);
      });

      var exampleBtn = $('[data-example="' + view + '"]', form);
      if (exampleBtn) {
        exampleBtn.addEventListener('click', function () {
          var example = EXAMPLES[view];
          if (!example) { return; }
          fillForm(form, example);
          toast('예시를 입력칸에 채웠습니다. 내용을 고친 뒤 ‘초안 만들기’를 눌러 주세요.');
          var first = formFields(form)[0];
          if (first) { first.focus(); }
        });
      }
    });

    /* 결과 패널 복사·인쇄 */
    $$('.result-body').forEach(function (holder) {
      holder.addEventListener('click', function (e) {
        var copyBtn = e.target.closest('[data-copy]');
        var printBtn = e.target.closest('[data-print]');
        var doc = holder.querySelector('.doc');

        if (copyBtn && doc) {
          var text = doc.innerText.replace(/\n{3,}/g, '\n\n');
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
              toast('초안 전체를 복사했습니다. 문서에 붙여 넣으세요.');
            }).catch(function () { fallbackCopy(text); });
          } else {
            fallbackCopy(text);
          }
        }
        if (printBtn) { window.print(); }
      });
    });

    function fallbackCopy(text) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('초안 전체를 복사했습니다.'); }
      catch (err) { toast('복사가 차단되었습니다. 내용을 직접 선택해 주세요.'); }
      document.body.removeChild(ta);
    }

    /* 메뉴 */
    $$('.nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () { navigate(btn.getAttribute('data-view')); });
    });

    var brand = $('.brand');
    if (brand) {
      brand.addEventListener('click', function (e) {
        e.preventDefault();
        navigate('home');
      });
    }

    var homeBtn = document.getElementById('startExample');
    if (homeBtn) {
      homeBtn.addEventListener('click', function () {
        var form = $('form[data-form="plan"]');
        if (form) { fillForm(form, EXAMPLES.plan); }
        navigate('plan');
        window.setTimeout(function () {
          var minutesField = document.getElementById('plan-minutes');
          if (minutesField) {
            minutesField.focus();
            minutesField.select();
          }
          toast('예시를 채웠습니다. 시간을 바꾸거나 내용을 고친 뒤 ‘초안 만들기’를 눌러 주세요.');
        }, 120);
      });
    }

    /* 모바일 메뉴 열고 닫기 */
    if (menuToggle) {
      menuToggle.addEventListener('click', function () {
        if (sidebar && sidebar.classList.contains('is-open')) { closeMenu(); }
        else { openMenu(); }
      });
    }
    if (scrim) { scrim.addEventListener('click', closeMenu); }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeMenu(); }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 860) { closeMenu(); }
    });

    window.addEventListener('hashchange', function () {
      showView(viewFromHash());
    });

    showView(viewFromHash(), { scroll: false });
  }

  /* 테스트·재사용을 위해 순수 함수 일부 노출 */
  window.EduON = {
    buildSchedule: buildSchedule,
    allocateMinutes: allocateMinutes,
    buildPlan: buildPlan,
    buildPpt: buildPpt,
    buildPractice: buildPractice,
    buildOutreach: buildOutreach,
    buildOperation: buildOperation,
    EXAMPLES: EXAMPLES
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
