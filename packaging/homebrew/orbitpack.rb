class Orbitpack < Formula
  desc "Package AI agents into one versioned file"
  homepage "https://github.com/netunolabs/orbitpack"
  url "@URL@"
  sha256 "@SHA256@"
  license "MIT"

  depends_on "node"

  allow_network_access! :build

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec.glob("bin/*")
  end

  test do
    (testpath/"marketing/pack.yaml").write <<~YAML
      format: 1
      name: marketing
      version: 1.0.0
      agents:
        - ads
    YAML
    (testpath/"marketing/agents/ads/prompt.md").write "You write ads.\n"

    assert_equal version.to_s, shell_output("#{bin}/orbitpack --version").chomp
    system bin/"orbitpack", "build", "marketing"
    assert_match "marketing 1.0.0, 1 agent", shell_output("#{bin}/orbitpack validate marketing.pack")

    (testpath/"marketing/notes.txt").write "Not part of a pack.\n"
    assert_match "notes.txt", shell_output("#{bin}/orbitpack validate marketing 2>&1", 1)
  end
end
