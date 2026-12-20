# Build status

- Run: 50696660364
- Commit: d607afac1f41576db8855d37653cca33136bc28b
- Job status: failure

```text
    /Applications/Xcode_16.4.app/Contents/Developer/usr/bin/xcodebuild -project RaadTeacher.xcodeproj -scheme RaadTeacher -configuration Release -sdk iphoneos -derivedDataPath build CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build

Build settings from command line:
    CODE_SIGNING_ALLOWED = NO
    CODE_SIGNING_REQUIRED = NO
    SDKROOT = iphoneos18.5

--- xcodebuild: WARNING: Using the first of multiple matching destinations:
{ platform:iOS, id:dvtdevice-DVTiPhonePlaceholder-iphoneos:placeholder, name:Any iOS Device }
{ platform:macOS, arch:arm64, variant:Designed for [iPad,iPhone], id:a1a7f0d575c73464727f91f9bffbd354e767ef3d, name:My Mac }
{ platform:iOS Simulator, id:dvtdevice-DVTiOSDeviceSimulatorPlaceholder-iphonesimulator:placeholder, name:Any iOS Simulator Device }
ComputePackagePrebuildTargetDependencyGraph

Prepare packages

CreateBuildRequest

SendProjectDescription

CreateBuildOperation

ComputeTargetDependencyGraph
note: Building targets in dependency order
note: Target dependency graph (1 target)
    Target 'RaadTeacher' in project 'RaadTeacher' (no dependencies)

GatherProvisioningInputs

CreateBuildDescription

ExecuteExternalTool /Applications/Xcode_16.4.app/Contents/Developer/usr/bin/actool --print-asset-tag-combinations --output-format xml1 /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets

ExecuteExternalTool /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang -v -E -dM -isysroot /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/SDKs/iPhoneOS18.5.sdk -x c -c /dev/null

ExecuteExternalTool /Applications/Xcode_16.4.app/Contents/Developer/usr/bin/actool --version --output-format xml1

ExecuteExternalTool /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc --version

ExecuteExternalTool /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/ld -version_details

Build description signature: 026e625bcce26e3fec972061de0cc46b
Build description path: /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/XCBuildData/026e625bcce26e3fec972061de0cc46b.xcbuilddata
CreateBuildDirectory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher.xcodeproj
    builtin-create-build-directory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex

CreateBuildDirectory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher.xcodeproj
    builtin-create-build-directory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products

ClangStatCache /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang-stat-cache /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/SDKs/iPhoneOS18.5.sdk /Users/runner/work/raad-teacher-app/raad-teacher-app/build/SDKStatCaches.noindex/iphoneos18.5-22F76-a529daf784b3616c7c04a36aeb7f5c05.sdkstatcache
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher.xcodeproj
    /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang-stat-cache /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/SDKs/iPhoneOS18.5.sdk -o /Users/runner/work/raad-teacher-app/raad-teacher-app/build/SDKStatCaches.noindex/iphoneos18.5-22F76-a529daf784b3616c7c04a36aeb7f5c05.sdkstatcache

CreateBuildDirectory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/EagerLinkingTBDs/Release-iphoneos
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher.xcodeproj
    builtin-create-build-directory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/EagerLinkingTBDs/Release-iphoneos

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher-c2a2305dcd68f4b4e7370955011dac1e-VFS-iphoneos/all-product-headers.yaml
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher.xcodeproj
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher-c2a2305dcd68f4b4e7370955011dac1e-VFS-iphoneos/all-product-headers.yaml

CreateBuildDirectory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher.xcodeproj
    builtin-create-build-directory /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher.hmap (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher.hmap

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher.DependencyStaticMetadataFileList (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher.DependencyStaticMetadataFileList

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher.DependencyMetadataFileList (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher.DependencyMetadataFileList

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-project-headers.hmap (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-project-headers.hmap

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-own-target-headers.hmap (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-own-target-headers.hmap

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-generated-files.hmap (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-generated-files.hmap

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-all-target-headers.hmap (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-all-target-headers.hmap

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-all-non-framework-target-headers.hmap (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-all-non-framework-target-headers.hmap

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher_const_extract_protocols.json (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher_const_extract_protocols.json

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.SwiftFileList (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.SwiftFileList

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.SwiftConstValuesFileList (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.SwiftConstValuesFileList

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.LinkFileList (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.LinkFileList

WriteAuxiliaryFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher-OutputFileMap.json (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    write-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher-OutputFileMap.json

MkDir /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    /bin/mkdir -p /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app

MkDir /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_output/thinned (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    /bin/mkdir -p /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_output/thinned

MkDir /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_output/unthinned (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    /bin/mkdir -p /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_output/unthinned

GenerateAssetSymbols /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    /Applications/Xcode_16.4.app/Contents/Developer/usr/bin/actool /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets --compile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app --output-format human-readable-text --notices --warnings --export-dependency-info /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_dependencies --output-partial-info-plist /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_generated_info.plist --app-icon AppIcon --compress-pngs --enable-on-demand-resources YES --development-region en --target-device iphone --minimum-deployment-target 17.0 --platform iphoneos --bundle-identifier com.raad.teacher --generate-swift-asset-symbol-extensions NO --generate-swift-asset-symbols /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols.swift --generate-objc-asset-symbols /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols.h --generate-asset-symbol-index /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols-Index.plist
/* com.apple.actool.document.warnings */
/Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets:./AppIcon.appiconset/[][iphone][1024x1024][][][1x][][][][][2d][icon-1024.png]: warning: The app icon set "AppIcon" has an unassigned child.
/* com.apple.actool.compilation-results */
/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols-Index.plist
/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols.h
/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols.swift


CpResource /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app/sijilli.html /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Resources/sijilli.html (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    builtin-copy -exclude .DS_Store -exclude CVS -exclude .svn -exclude .git -exclude .hg -resolve-src-symlinks /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Resources/sijilli.html /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app

CpResource /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app/generator.html /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Resources/generator.html (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    builtin-copy -exclude .DS_Store -exclude CVS -exclude .svn -exclude .git -exclude .hg -resolve-src-symlinks /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Resources/generator.html /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app

CompileAssetCatalogVariant thinned /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    /Applications/Xcode_16.4.app/Contents/Developer/usr/bin/actool /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets --compile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_output/thinned --output-format human-readable-text --notices --warnings --export-dependency-info /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_dependencies_thinned --output-partial-info-plist /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_generated_info.plist_thinned --app-icon AppIcon --compress-pngs --enable-on-demand-resources YES --development-region en --target-device iphone --minimum-deployment-target 17.0 --platform iphoneos
/* com.apple.actool.document.warnings */
/Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets:./AppIcon.appiconset/[][iphone][1024x1024][][][1x][][][][][2d][icon-1024.png]: warning: The app icon set "AppIcon" has an unassigned child.
/* com.apple.actool.compilation-results */
/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_generated_info.plist_thinned


LinkAssetCatalog /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Assets.xcassets (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    builtin-linkAssetCatalog --thinned /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_output/thinned --thinned-dependencies /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_dependencies_thinned --thinned-info-plist-content /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_generated_info.plist_thinned --unthinned /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_output/unthinned --unthinned-dependencies /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_dependencies_unthinned --unthinned-info-plist-content /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_generated_info.plist_unthinned --output /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app --plist-output /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_generated_info.plist

ProcessInfoPlistFile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app/Info.plist /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Info.plist (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    builtin-infoPlistUtility /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/Info.plist -producttype com.apple.product-type.application -genpkginfo /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app/PkgInfo -expandbuildsettings -format binary -platform iphoneos -additionalcontentfile /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/assetcatalog_generated_info.plist -requiredArchitecture arm64 -o /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/RaadTeacher.app/Info.plist

SwiftDriver RaadTeacher normal arm64 com.apple.xcode.tools.swift.compiler (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    builtin-SwiftDriver -- /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc -module-name RaadTeacher -O -whole-module-optimization -enforce-exclusivity\=checked @/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.SwiftFileList -enable-bare-slash-regex -enable-experimental-feature DebugDescriptionMacro -sdk /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/SDKs/iPhoneOS18.5.sdk -target arm64-apple-ios17.0 -g -module-cache-path /Users/runner/work/raad-teacher-app/raad-teacher-app/build/ModuleCache.noindex -Xfrontend -serialize-debugging-options -swift-version 5 -I /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos -F /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos -c -num-threads 5 -Xcc -ivfsstatcache -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/SDKStatCaches.noindex/iphoneos18.5-22F76-a529daf784b3616c7c04a36aeb7f5c05.sdkstatcache -output-file-map /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher-OutputFileMap.json -use-frontend-parseable-output -save-temps -no-color-diagnostics -serialize-diagnostics -emit-dependencies -emit-module -emit-module-path /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.swiftmodule -validate-clang-modules-once -clang-build-session-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/ModuleCache.noindex/Session.modulevalidation -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/swift-overrides.hmap -emit-const-values -Xfrontend -const-gather-protocols-file -Xfrontend /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher_const_extract_protocols.json -Xcc -iquote -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-generated-files.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-own-target-headers.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-all-target-headers.hmap -Xcc -iquote -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-project-headers.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/include -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources-normal/arm64 -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/arm64 -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources -emit-objc-header -emit-objc-header-path /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher-Swift.h -working-directory /Users/runner/work/raad-teacher-app/raad-teacher-app -no-emit-module-separately-wmo

SwiftDriver\ Compilation RaadTeacher normal arm64 com.apple.xcode.tools.swift.compiler (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    builtin-Swift-Compilation -- /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc -module-name RaadTeacher -O -whole-module-optimization -enforce-exclusivity\=checked @/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.SwiftFileList -enable-bare-slash-regex -enable-experimental-feature DebugDescriptionMacro -sdk /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/SDKs/iPhoneOS18.5.sdk -target arm64-apple-ios17.0 -g -module-cache-path /Users/runner/work/raad-teacher-app/raad-teacher-app/build/ModuleCache.noindex -Xfrontend -serialize-debugging-options -swift-version 5 -I /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos -F /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos -c -num-threads 5 -Xcc -ivfsstatcache -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/SDKStatCaches.noindex/iphoneos18.5-22F76-a529daf784b3616c7c04a36aeb7f5c05.sdkstatcache -output-file-map /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher-OutputFileMap.json -use-frontend-parseable-output -save-temps -no-color-diagnostics -serialize-diagnostics -emit-dependencies -emit-module -emit-module-path /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher.swiftmodule -validate-clang-modules-once -clang-build-session-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/ModuleCache.noindex/Session.modulevalidation -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/swift-overrides.hmap -emit-const-values -Xfrontend -const-gather-protocols-file -Xfrontend /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher_const_extract_protocols.json -Xcc -iquote -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-generated-files.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-own-target-headers.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-all-target-headers.hmap -Xcc -iquote -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-project-headers.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/include -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources-normal/arm64 -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/arm64 -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources -emit-objc-header -emit-objc-header-path /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher-Swift.h -working-directory /Users/runner/work/raad-teacher-app/raad-teacher-app -no-emit-module-separately-wmo

SwiftCompile normal arm64 Compiling\ AppStore.swift,\ RaadTeacherApp.swift,\ WebCoordinator.swift,\ GeneratedAssetSymbols.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/AppStore.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/RaadTeacherApp.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/WebCoordinator.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols.swift (in target 'RaadTeacher' from project 'RaadTeacher')

CompileSwift normal arm64 (in target 'RaadTeacher' from project 'RaadTeacher')
    cd /Users/runner/work/raad-teacher-app/raad-teacher-app
    
/Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/WebCoordinator.swift:250:38: error: 'WKOpenPanelParameters' is only available in iOS 18.4 or newer
        runOpenPanelWith parameters: WKOpenPanelParameters,
                                     ^
/Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/WebCoordinator.swift:248:10: note: add @available attribute to enclosing instance method
    func webView(
         ^
/Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/WebCoordinator.swift:7:13: note: add @available attribute to enclosing class
final class WebCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate, UIDocumentPickerDelegate {
            ^

Failed frontend command:
/Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swift-frontend -frontend -c /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/AppStore.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/RaadTeacherApp.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/WebCoordinator.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols.swift -supplementary-output-file-map /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/supplementaryOutputs-1 -target arm64-apple-ios17.0 -Xllvm -aarch64-use-tbi -enable-objc-interop -stack-check -sdk /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/SDKs/iPhoneOS18.5.sdk -I /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos -F /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos -no-color-diagnostics -g -debug-info-format\=dwarf -dwarf-version\=4 -module-cache-path /Users/runner/work/raad-teacher-app/raad-teacher-app/build/ModuleCache.noindex -swift-version 5 -enforce-exclusivity\=checked -O -serialize-debugging-options -const-gather-protocols-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacher_const_extract_protocols.json -enable-experimental-feature DebugDescriptionMacro -enable-bare-slash-regex -empty-abi-descriptor -validate-clang-modules-once -clang-build-session-file /Users/runner/work/raad-teacher-app/raad-teacher-app/build/ModuleCache.noindex/Session.modulevalidation -Xcc -working-directory -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app -resource-dir /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift -file-compilation-dir /Users/runner/work/raad-teacher-app/raad-teacher-app -Xcc -ivfsstatcache -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/SDKStatCaches.noindex/iphoneos18.5-22F76-a529daf784b3616c7c04a36aeb7f5c05.sdkstatcache -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/swift-overrides.hmap -Xcc -iquote -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-generated-files.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-own-target-headers.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-all-target-headers.hmap -Xcc -iquote -Xcc /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/RaadTeacher-project-headers.hmap -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Products/Release-iphoneos/include -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources-normal/arm64 -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/arm64 -Xcc -I/Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources -module-name RaadTeacher -frontend-parseable-output -disable-clang-spi -target-sdk-version 18.5 -target-sdk-name iphoneos18.5 -external-plugin-path /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/usr/lib/swift/host/plugins\#/Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/usr/bin/swift-plugin-server -external-plugin-path /Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/usr/local/lib/swift/host/plugins\#/Applications/Xcode_16.4.app/Contents/Developer/Platforms/iPhoneOS.platform/Developer/usr/bin/swift-plugin-server -in-process-plugin-server-path /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift/host/libSwiftInProcPluginServer.dylib -plugin-path /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift/host/plugins -plugin-path /Applications/Xcode_16.4.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/local/lib/swift/host/plugins -enable-default-cmo -num-threads 5 -o /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/AppStore.o -o /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacherApp.o -o /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/WebCoordinator.o -o /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/GeneratedAssetSymbols.o -index-unit-output-path /RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/AppStore.o -index-unit-output-path /RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/RaadTeacherApp.o -index-unit-output-path /RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/WebCoordinator.o -index-unit-output-path /RaadTeacher.build/Release-iphoneos/RaadTeacher.build/Objects-normal/arm64/GeneratedAssetSymbols.o
note: Disabling previews because SWIFT_VERSION is set and SWIFT_OPTIMIZATION_LEVEL=-O, expected -Onone (in target 'RaadTeacher' from project 'RaadTeacher')
** BUILD FAILED **


The following build commands failed:
	CompileSwift normal arm64 (in target 'RaadTeacher' from project 'RaadTeacher')
	SwiftCompile normal arm64 Compiling\ AppStore.swift,\ RaadTeacherApp.swift,\ WebCoordinator.swift,\ GeneratedAssetSymbols.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/AppStore.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/RaadTeacherApp.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/RaadTeacher/WebCoordinator.swift /Users/runner/work/raad-teacher-app/raad-teacher-app/build/Build/Intermediates.noindex/RaadTeacher.build/Release-iphoneos/RaadTeacher.build/DerivedSources/GeneratedAssetSymbols.swift (in target 'RaadTeacher' from project 'RaadTeacher')
	Building project RaadTeacher with scheme RaadTeacher and configuration Release
(3 failures)
```
