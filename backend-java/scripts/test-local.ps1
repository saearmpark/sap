# Windows에서 사용자 폴더나 임시 경로에 한글 등 비ASCII 문자가 있으면
# Mockito가 에이전트 jar 경로를 처리하지 못해 테스트가 실패합니다.
# ASCII 경로의 임시 폴더를 만들어 그 경로로 전체 테스트를 실행합니다.
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$base = if ($env:PUBLIC) { $env:PUBLIC } else { "$env:SystemDrive\" }
$temp = Join-Path $base "sap-mvn-tmp"
New-Item -ItemType Directory -Force -Path $temp | Out-Null
$tempArg = $temp.Replace("\", "/")

& (Join-Path $root "mvnw.cmd") --batch-mode --no-transfer-progress test "-Dsurefire.argLine=-Dnet.bytebuddy.experimental=true -Djava.io.tmpdir=$tempArg"
exit $LASTEXITCODE
