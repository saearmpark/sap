import { execFileSync } from "node:child_process";

// 한글·공백이 들어간 경로는 Windows의 일부 빌드 도구에서 문제를 일으킬 수 있어
// 저장소에 추적되는 파일 경로는 ASCII와 공백 없는 이름만 허용합니다.
const output = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" });
const paths = output.split("\0").filter(Boolean);
const invalid = paths.filter((path) => /[^\x00-\x7F]/.test(path) || /\s/.test(path));

if (invalid.length) {
  console.error("파일 경로에는 ASCII 문자만 사용하고 공백을 넣지 마세요:");
  for (const path of invalid) console.error(`  ${path}`);
  process.exit(1);
}

console.log(`Checked ${paths.length} tracked paths.`);
