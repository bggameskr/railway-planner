# 철도망 계획 지도

NIMBY Rails 철도망을 이동 중에도 미리 계획하기 위한 웹 지도입니다. OpenStreetMap 위에 높이맵(경사·고도)과 인구밀도를 겹쳐 보고, 선로와 역을 그립니다.

## 실행

- **GitHub Pages:** 저장소 Settings → Pages에서 `main` 브랜치의 `/ (root)`를 고르면 `https://<아이디>.github.io/<저장소>/`에서 열립니다.
- **로컬:** `index.html`을 브라우저로 바로 열어도 됩니다. 빌드 과정은 없습니다.

## 파일 구조

| 파일 | 내용 |
|---|---|
| `index.html` | 화면 뼈대(목록·메뉴 버튼, 도구 막대, 패널) |
| `css/style.css` | 모든 스타일 |
| `js/util.js` | 공통 도우미, 아이콘, 거리·투영 계산 |
| `js/store.js` | 저장(localStorage), 레이어 설정 기본값, 되돌리기 기록 |
| `js/layers.js` | 지도, 기본 지도(OSM), 높이맵, 인구밀도, 역세권 인구 계산 |
| `js/places.js` | 역 주변 지명(벡터 타일에서 이름 읽기) |
| `js/draw.js` | 선로·역 그리기, 편집 손잡이, 스냅·편입 |
| `js/panels.js` | 고도 프로필, 정보 패널, 레이어 메뉴, 계획 메뉴 |
| `js/list.js` | 선로·역 목록 창, 폴더 |
| `js/spec.js` | 구간 사양(선로 수·최고속도·상태) 보기와 한꺼번에 정하기 |
| `js/io.js` | 내보내기·가져오기·공유 링크, 내 위치, 단축키, 시작 |

스크립트는 ES 모듈이 아닌 일반 스크립트라서 `index.html`에 적힌 순서대로 불러옵니다. 파일 사이에서 최상위 `const`/`let`/`function`을 공유하므로 순서를 바꾸지 마세요. (모듈을 쓰지 않는 이유는 로컬 파일로 열 때도 동작하게 하기 위해서입니다.)

## 데이터 출처

- 지도: © [OpenStreetMap](https://www.openstreetmap.org/copyright) 기여자
- 지형: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
- 인구: [WorldPop](https://www.worldpop.org/) 2020, 100 m·1 km (CC BY 4.0), Esri 이미지 서비스 경유
- 역 주변 지명: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org/), 자료는 OpenStreetMap

NIMBY Rails 게임은 GHSL 인구 데이터를 쓰기 때문에 게임 안의 인구 분포와는 다를 수 있습니다.

## 디버그

주소 끝에 `#debug`를 붙여 열면 콘솔에서 `window.__nrp`로 설정·지도 객체에 접근할 수 있습니다.
