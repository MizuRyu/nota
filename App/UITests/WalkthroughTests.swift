import XCTest

/// iPhone のアプリで、見本のメモを開く、新規メモを書く、検索する、削除するを順に実行する。
/// 録画に使うときは、xcodebuild を実行する環境に TEST_RUNNER_SCHEDA_PACE=倍率 を設定し、各操作の後の待ち時間に掛ける
final class WalkthroughTests: XCTestCase {
    @MainActor
    func testWalkthrough() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-SchedaDemo", "-AppleLanguages", "(ja)", "-AppleLocale", "ja_JP"]
        app.launch()

        let shopping = app.staticTexts["買う物"]
        XCTAssertTrue(shopping.waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["会議のメモ"].exists)
        XCTAssertTrue(app.staticTexts["読みたい本"].exists)
        pause(2)

        // 画像とリンクを含むメモ
        shopping.tap()
        let body = app.textViews.firstMatch
        XCTAssertTrue(body.waitForExistence(timeout: 5))
        XCTAssertTrue(body.links["店のページ"].waitForExistence(timeout: 5))
        pause(3)
        app.navigationBars.buttons.firstMatch.tap()
        pause(1)

        // 新規メモ。1 行目が一覧の題名になる
        app.buttons["新規メモ"].tap()
        let editor = app.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.tap()
        pause(1)
        editor.typeText("週末の予定\n")
        pause(0.5)
        editor.typeText("土曜は朝に散歩、午後に本屋\n")
        pause(2)
        app.navigationBars.buttons.firstMatch.tap()
        let created = app.staticTexts["週末の予定"]
        XCTAssertTrue(created.waitForExistence(timeout: 5))
        pause(2)

        // 検索
        let search = app.searchFields.firstMatch
        search.tap()
        search.typeText("会議")
        XCTAssertTrue(app.staticTexts["会議のメモ"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["週末の予定"].waitForNonExistence(timeout: 5))
        pause(2)
        search.buttons.firstMatch.tap()
        XCTAssertTrue(created.waitForExistence(timeout: 5))
        pause(1)

        // 左へのスワイプで削除
        let book = app.staticTexts["読みたい本"]
        book.swipeLeft()
        pause(1)
        app.buttons["削除"].firstMatch.tap()
        XCTAssertTrue(book.waitForNonExistence(timeout: 5))
        pause(2)
    }

    private func pause(_ seconds: Double) {
        guard let pace = ProcessInfo.processInfo.environment["SCHEDA_PACE"].flatMap(Double.init) else { return }
        Thread.sleep(forTimeInterval: seconds * pace)
    }
}
