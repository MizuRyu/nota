{
  description = "Nota の開発シェル（Xcode 本体と Swift ツールチェーンは含めない）";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAllSystems (pkgs: {
        # why not mkShell: stdenv の clang と SDK の環境変数が入り、Xcode の swift と xcodebuild が別の SDK を見る
        default = pkgs.mkShellNoCC {
          packages = [
            pkgs.xcodegen
            pkgs.bun
          ];
        };
      });
    };
}
