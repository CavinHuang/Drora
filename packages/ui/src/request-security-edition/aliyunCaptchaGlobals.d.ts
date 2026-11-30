// 阿里云验证码 SDK 在页面里挂出的全局（还原自发行 bundle 官方 4.0.0 的调用形态，
// specs/request-security-edition.md §6：SDK 选项名属于外部契约，原样）。
// SDK 脚本由 aliyunCaptchaSdk.ts 按 URL 装载，装载后才有 initAliyunCaptcha。
export {};

declare global {
  interface Window {
    /** SDK 初始化入口；脚本装载完成前不存在。 */
    initAliyunCaptcha?: (options: {
      SceneId: string;
      region: string;
      prefix: string;
      mode: string;
      language?: string;
      captchaLogoImg?: string;
      showErrorTip: boolean;
      element: string;
      button: string;
      getInstance(instance: { show?: () => void; startTracelessVerification?: () => void }): void;
      success(captchaVerifyParam: string): void;
      fail(error: unknown): void;
      onError(error: unknown): void;
    }) => Promise<unknown> | undefined;
    /** SDK 读取的初始化区配置，每次 init 前写入。 */
    AliyunCaptchaConfig?: { region?: string; prefix?: string };
  }
}
