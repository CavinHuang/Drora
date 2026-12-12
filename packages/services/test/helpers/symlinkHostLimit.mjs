// 符号链接回归夹具共用的判定：一次创建符号链接的失败算不算「宿主建不了」。
// Windows 没有开发者模式／管理员权限时创建符号链接会失败，这种宿主限制下用例显式跳过（不静默弱化断言）；
// macOS／Linux 与具备权限的 Windows 都执行。
// 修复原因（2026-12-12，台账 114 返修，第一次独立复核查出）：原先捕获所有创建错误都算「宿主建不了符号链接」，
// 夹具自身坏了（父目录不存在 ENOENT、链接已存在 EEXIST）也会得到同一个跳过理由，测试进程照样退出 0。
// 这里只认宿主限制：权限类错误（EPERM／EACCES——Windows 缺 SeCreateSymbolicLinkPrivilege 时 libuv 报 EPERM，
// 没有开发者模式的 Windows 虚拟机里实测目录链接与文件链接都是 EPERM）与文件系统不支持（ENOTSUP）。其余错误由调用方原样抛出。
// 第二轮返修（第二次独立复核查出）：上一轮还把 UNKNOWN 算作宿主限制，理由是「libuv 没有映射的 Windows 错误码」——
// 可归因不明的错误码不能据此判定文件系统不支持符号链接，去掉；真遇到时用例失败，由人来看。
export function isSymlinkHostLimit(error) {
  return ["EPERM", "EACCES", "ENOTSUP"].includes(error?.code);
}
