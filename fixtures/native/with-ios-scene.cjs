const { withAppDelegate, withInfoPlist } = require("expo/config-plugins");

// UIKit in iOS 27 expects the fixture's window to belong to a scene.
// Expo 55's generated AppDelegate still uses the older app-level window.
module.exports = function withIOSScene(config) {
  config = withInfoPlist(config, (config) => {
    config.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Default Configuration",
            UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).SceneDelegate"
          }
        ]
      }
    };
    return config;
  });

  return withAppDelegate(config, (config) => {
    const { contents } = config.modResults;
    if (contents.includes("class SceneDelegate:")) return config;
    const startReact =
      /#if os\(iOS\) \|\| os\(tvOS\)\n    window = UIWindow\(frame: UIScreen.main.bounds\)[\s\S]*?\n#endif/;
    if (!startReact.test(contents)) {
      throw new Error(
        "The Expo 55 fixture AppDelegate scene migration no longer matches"
      );
    }
    config.modResults.contents =
      contents.replace(startReact, "") +
      `
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let scene = scene as? UIWindowScene,
          let delegate = UIApplication.shared.delegate as? AppDelegate else { return }
    let window = UIWindow(windowScene: scene)
    self.window = window
    delegate.window = window
    delegate.reactNativeFactory?.startReactNative(withModuleName: "main", in: window, launchOptions: nil)
  }
}
`;
    return config;
  });
};
