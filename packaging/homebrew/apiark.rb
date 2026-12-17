cask "apiark" do
  version "0.4.16"

  on_arm do
    url "https://github.com/LuckyOz/oz-ark/releases/download/v#{version}/ApiArk_#{version}_aarch64.dmg",
        verified: "github.com/LuckyOz/oz-ark/"
    sha256 :no_check
  end

  on_intel do
    url "https://github.com/LuckyOz/oz-ark/releases/download/v#{version}/ApiArk_#{version}_x64.dmg",
        verified: "github.com/LuckyOz/oz-ark/"
    sha256 :no_check
  end

  name "ApiArk"
  desc "Local-first API development platform"
  homepage "https://github.com/LuckyOz/oz-ark"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :monterey"

  app "ApiArk.app"

  caveats <<~EOS
    If macOS Gatekeeper blocks ApiArk on ad-hoc signed builds, install with --no-quarantine or run:
      xattr -cr /Applications/ApiArk.app
  EOS

  zap trash: [
    "~/.apiark",
    "~/Library/Application Support/dev.apiark.app",
    "~/Library/Caches/dev.apiark.app",
    "~/Library/Preferences/dev.apiark.app.plist",
    "~/Library/Saved Application State/dev.apiark.app.savedState",
  ]
end
