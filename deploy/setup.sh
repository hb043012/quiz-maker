#!/usr/bin/env bash
# Ubuntu 서버 한 대에 quiz-maker를 설치하고 실행한다.
#
#   curl -fsSL https://raw.githubusercontent.com/hb043012/quiz-maker/main/deploy/setup.sh | bash
#
# 하는 일
#   1. Docker 설치 (이미 있으면 건너뜀)
#   2. 메모리 1GB 서버에서도 빌드가 멈추지 않게 스왑 2GB 추가 (이미 있으면 건너뜀)
#   3. 저장소를 ~/quiz-maker 에 받거나 최신으로 갱신
#   4. .env 가 없으면 만든다: DB 비밀번호는 무작위로, Claude API 키는 입력받는다
#   5. docker compose 로 앱 + PostgreSQL 을 띄우고 /health 로 확인
#
# 다시 실행하면 최신 코드로 갱신해서 다시 띄운다 (DB 데이터와 .env 는 유지).
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/hb043012/quiz-maker.git}"
APP_DIR="${APP_DIR:-$HOME/quiz-maker}"

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

# curl | bash 로 실행하면 표준 입력이 스크립트라서, 질문은 터미널에서 직접 읽는다.
ask_secret() {
  local prompt=$1 value
  if [ ! -r /dev/tty ]; then
    echo "터미널이 없어 입력을 받을 수 없습니다. ANTHROPIC_API_KEY 환경 변수로 넘겨 주세요." >&2
    exit 1
  fi
  read -r -s -p "$prompt" value </dev/tty
  echo >&2
  printf '%s' "$value"
}

log "1/5 Docker 확인"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo systemctl enable --now docker >/dev/null 2>&1 || true
# 이번 실행에서는 그룹을 새로 읽지 않아도 되도록 sudo 로 docker 를 부른다.
sudo usermod -aG docker "$USER" || true
DOCKER="sudo docker"

log "2/5 스왑 확인"
if [ "$(swapon --show --noheadings | wc -l)" -eq 0 ]; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
free -h | head -3

log "3/5 코드 받기 ($APP_DIR)"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"

log "4/5 환경 변수 (.env)"
if [ ! -f .env ]; then
  cp .env.example .env
  sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env
  KEY="${ANTHROPIC_API_KEY:-}"
  if [ -z "$KEY" ]; then
    KEY="$(ask_secret 'Claude API 키를 붙여넣고 Enter (화면에 안 보여요. 비워 두면 예시 문제 모드): ')"
  fi
  if [ -n "$KEY" ]; then
    sed -i "s|^ANTHROPIC_API_KEY=.*|ANTHROPIC_API_KEY=$KEY|" .env
  else
    sed -i 's/^QUIZ_GENERATOR=.*/QUIZ_GENERATOR=sample/' .env
  fi
  chmod 600 .env
  echo ".env 를 만들었습니다. (나중에 바꾸려면: nano $APP_DIR/.env 후 이 스크립트를 다시 실행)"
else
  echo "기존 .env 를 그대로 씁니다."
fi

log "5/5 빌드하고 실행 (처음에는 5~10분 걸려요)"
$DOCKER compose up -d --build

echo -n "서버가 켜지길 기다리는 중"
for _ in $(seq 1 60); do
  if curl -fsS http://localhost/health >/dev/null 2>&1; then
    IP="$(curl -fsS -m 3 https://checkip.amazonaws.com 2>/dev/null || hostname -I | awk '{print $1}')"
    echo
    log "완료! 브라우저에서 http://$IP 로 접속하세요."
    $DOCKER compose ps
    exit 0
  fi
  echo -n "."
  sleep 5
done
echo
echo "5분 안에 켜지지 않았어요. 아래 로그를 확인해 주세요:" >&2
$DOCKER compose logs --tail 50 app >&2
exit 1
