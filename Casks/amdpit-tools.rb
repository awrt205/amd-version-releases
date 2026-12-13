cask "amdpit-tools" do
  version "2.0.0"

  name "AMD+Pit"
  desc "Ứng dụng quản lý đa tài khoản AI Desktop, bàn giao ngữ cảnh & MCP Mesh do AMD+ phát triển"
  homepage "https://amdplus.local"

  auto_updates true

  app "AMD+.app"

  postflight_steps do
    run "/usr/bin/xattr",
        args: ["-cr", "{{appdir}}/AMD+.app"],
        sudo: true
  end

  zap trash: [
    "~/Library/Application Support/com.amdplus.app",
    "~/Library/Caches/com.amdplus.app",
    "~/Library/Preferences/com.amdplus.app.plist",
    "~/Library/Saved Application State/com.amdplus.app.savedState",
  ]
end
