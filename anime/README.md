# 오늘의 애니

기분과 길이로 애니메이션을 추천하고, 친구들과 본 애니·평점·한줄평·추천을 나누는 사이트입니다.

## 바로 쓰기 (GitHub Pages)

https://leejueun0324.github.io/game/anime/ 에 올라가 있습니다. 기록은 각자의 브라우저에 저장되고, 친구와는 **내 목록 링크**를 주고받아 서로의 목록과 추천을 봅니다. 기록이 바뀌면 링크를 다시 보내야 합니다.

## 자동으로 이어지는 모임으로 쓰기 (Cloudflare에 배포)

무료 요금제로 쓸 수 있고, 데이터베이스는 배포할 때 자동으로 만들어집니다.

1. https://dash.cloudflare.com 에 가입합니다.
2. Workers 메뉴에서 새로 만들기 → GitHub 저장소 가져오기를 고르고 `game` 저장소를 연결합니다.
3. 설정을 이렇게 넣고 배포합니다.
   - 프로젝트 이름: `anime-friends` (`wrangler.jsonc`의 `name`과 같아야 합니다)
   - 빌드 명령: 비워 두기
   - 배포 명령: `npx wrangler deploy`
   - 루트 디렉터리(경로): `anime`
4. 나온 주소(`https://anime-friends.<계정>.workers.dev`)를 열고 **모임 만들기**를 누릅니다.
5. 별명과 비밀번호를 정하고, **초대 링크**를 친구들에게 보냅니다.

모임에 처음 참여한 사람이 관리자입니다. 비밀번호를 잊은 친구에게 임시 비밀번호를 만들어 주거나 내보낼 수 있습니다. 관리자 자신의 비밀번호는 되찾을 방법이 없으니 잊지 마세요.

내 컴퓨터에서 시험하려면 `npm install` 다음 `npm run dev`를 실행합니다.

## 파일

- `worker.js`: 모임 서버. 비밀번호는 PBKDF2로 변환해 저장하고, 기록은 모임 참여자만 볼 수 있습니다.
- `public/data.js`: 작품 목록. 작품을 추가하려면 `ANIME` 배열에 한 줄을 넣습니다. `art`는 표지가 없을 때 대신 보이는 그림입니다.
- `public/more.js`: 추가 작품 목록. 표지는 `public/sheets/`의 묶음 이미지에서 칸을 골라 씁니다.
- `public/covers/`: 작품 표지(`<id>.jpg`).
- `public/store.js`: 기록 저장. claude.ai 페이지, 모임 서버, 브라우저 저장 중 알맞은 방식을 고릅니다.
- `public/app.js`, `public/style.css`: 화면 동작과 디자인

표지는 TMDB와 AniList에서 받았으며 저작권은 각 작품의 권리자에게 있습니다.
