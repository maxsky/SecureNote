// 导入的设备测试用的样本（integration_test/otp_move_test.dart）：Aegis 3.4.3 for Android 用 D45 的假账号导出的加密备份，
// 原件在 OTPWard 的 otpward/testdata/aegis-3.4.3-encrypted.json（2026-12-15 在模拟器上导出），密码是 [aegisSamplePassword]。
// 里面有 3 个 TOTP（Example、Test Corp 在分组「工作」里，示例）、1 个 HOTP、1 个 Steam，都是假的。

const aegisSamplePassword = 'otpward-sample-1';

const aegisEncryptedSample = r'''{
    "version": 1,
    "header": {
        "slots": [
            {
                "type": 1,
                "uuid": "57d3e982-5df1-46f6-afdd-558c4c244df9",
                "key": "44579c67005cea117ac3d81d1e5947ac94749074993a3551990a638364db8ce9",
                "key_params": {
                    "nonce": "6971fe4a3efcce49914e917c",
                    "tag": "0fd7f605fbe602784fd9b3fb950d3dff"
                },
                "n": 32768,
                "r": 8,
                "p": 1,
                "salt": "0499fb85194c1764a2acae18c88cd3e9f0620df88271f494e8065cd0534f03d1",
                "repaired": true,
                "is_backup": false
            }
        ],
        "params": {
            "nonce": "ea32e1ed7138e5586b553a46",
            "tag": "2d2557c1e43d1d4c58981111694c0204"
        }
    },
    "db": "3xwaQoPkej8G+ZoD7HWnpsShIhCP871c8zYjxZ+XRqXWhl6bgSzWWYegcOtZlJo8b57ebkOqUoQ5h57Bf8zLpWW+B\/M3jT7jXzz+6SY+ddAyyEGw00XGEG7GtLSNbyI7jMN8vekOVDs8Ib+5FKxQ0hnZiXIABYeI5UiOG+1h1\/K9jkcTdr6ZJ7iKrwUVsrIgbfuhWnxCynjCbba7onibwDlpi2gPanpAcJ6jldfN9P6uiGKAwbfa9kLQG4fH+mUPok3zGCAV5AC2jquPw7VweNCniCVkTNQbq0IDWqoU91ARzgM5Q5bSameKT7xCn6r0wzc3JuTHg3HDs0VAElsfqlJn7XqYIgyRQDiGxJQ9Jc5rKvcHVlGqFcAyJT+DHItEcVVStEDsqaWPhTekU5Hn9blaQMChicyjHG+TkDMl4uhbxIOybaV+nj617KEERghcL\/Z1cnFYdqXxDLfwBUBG\/JhRMk\/7AYAB\/P8vrG49lhRuYc0ndQJcr4Z7svQhHFio5hjE0iU8uT4U9oBq4KbjkM\/knTmdwmdqTNOA5OUnzSm9BtI9HwIMJC1eE7Z08FMAq4hDv1Rbt1W31HdCZ\/aWT6nanHWDlztWRCsCFHy9cU7LuN\/g3V6gXGdvFQRj18rtdVsMLlUtW0W7OBCbKLAHPnrg\/mPhP2Kv3vo5Ce7pvDsKnn0q591M9244DD0cAvSofaxeQLcMhI9mG4pWUJPZGXpFni5kZyANgqc9\/9YkHFmQldwbYPE4Ctq8NiUbj9FMheMXRn\/DbmMsF2JRLhTgXWJoAAAx8F1kPfKgCthZBMg060CBI3XkSZ5k\/C+eHKR1fqwvW58K81z6vJmXPzLu6ZUF\/M8Ayoc7zRu0mC3PDfiWTHrLG0aoPtEQomBui4aDJZscAlKaojSuSoDZiNGpjhE1L+HTdS7tZk9KXClmUJLuZ46kwzzE5sGob6XATBitZZnkUNJbtmjG6rIfhUBc9l8XCmE1d2FbvOQVpCPEC7REj3h1+MbdOx5DXQegnzIYe0F3f7Ee7UHEplUR\/gahA0yI41y0qwE7po6tq4GXOwPwkKUCypjc8UnFQ7P48462MomK5YtMJdZokDDwDK7TwIE4y5RRwJZgcBQXQ+qu\/C0hyZ36n+eZb2t0s3OqjJYHYWgstV7CTaQ9TCs0NePJjx7b\/16SCu3TlJkLodpH9BOMd9\/suNWOS5xH\/lYquTL2TGF8EJYXPk1D\/lG7NQTPdTYKHNf1Ake9LXsyvPaXUnR97ot54NTFROTNvzLtXA1TTqmiMnv6XNlV+mR9USf0QeO85o4Orgim7vbVYmyyfeRFWWJ4IW4+n25jiu4CusFiBKkBMR2TgT0Z8xPP0T81fHf6R3e3vkNPY0CCeOogT2a0ZLwJJUUPQgwr2MFzYIJwLlUts4W2wnOCk\/tbT\/yDWiWI3Y3HACO2FC+iM1viamgZexg+gzYm41MWcbQU9vwBjfkkI5J7cIXvAG05zoCVNxKtosfJKWNJQiefOP31O++ZlVRvmgA\/79V+dAgFI7y\/obv5wBL7oXRviQoLBZyX8rmCCVHRx94NwQHWpa1R\/XCfRLD\/CQfU8qAAzbk0YC+3L2Q9fnAzTY8x0qmZdgJp9XO+LNMbbp2l73V2ChGqDHjs8KKyPXMdGZ3U5Dk9Svd+g0XFRm6BXHOsaAsUEfPU+rVmsbZaeS6WXO6jcS9ajLr6P690ZlYKiv3r5pp5rmVTxz2oqDxBOnyYQqgHjarflaA0DEqHy2pVhlKisxXclJpTF1tn4XemqpKZqnZ58pLoj0WunbEm95YpQMr9BwjEai0w08arU\/qALYZpkC7qXanqkdfRIIqaxoF78ymhIHibn0bJZpIS0hvfZktfZCgQzmTT9RLfSodrT9TRc1s4kfdJLQP1NyGft4rVylhKvwqtirPXuRIEXP4lZnDmS8SxiwcBPNTk79Ka2BAyn4T9zwMAd8Xlfgr7nedDyabIDV3hAaH6wJUVUcqQWvWw8+GuYNAz1Y4VWwMPgocZamgWuFEmGNlpVe2HSVxapJmCBrIA2qR8C1TEoUpcc56EzLQvd1K4Agbzp3xFRSv92rCdFOVwoau6qGQSap1yzn1uYmRyoCgK7w9UCCVJWcL1hXZ5aejBAl7oe0BrUqmLr9lqiJ2vYRtWg3UwSeREWrUEMRtlcLbg2OCOp71qOWhyPHoVqqF1zrmiIpPROk8jEADnu\/qI5Q2hj7BiQQnZVVrqVMK60Res2kaGK739YjZA5WzncrcBocjIGiOd3dFFQHzz+2HEOBEpWew1dvaOoYoY8PxX4pjm0n0tXZWdU7zqyP7I32JzrqX6Y35PA\/ebWhOP7MVzcbjtmtjbcSj\/FoEC3sV3Q48mC50Nw9ihjsEQVV1SL0ChN6cmGeEM2b5w6SWi6ybfxTW0wK56Bs9MVHwbnruazK9Ipu3kqepsgF+c3464Nss8uMsUCHMVkTq2yL7DzjBds9egrvbUpKkyv3iWQn0FOGUrSG1FCqqDEegsta\/zh2c77y4AVJFs83fXxkoEO200zogD+lWYB5Y2D3UWIx9\/n2Q\/jMGdYXaDo9iYuYAEvXoctoMGhC2cv3ZQpNabiylVBy5xuBDdh37At1mqNSU6HllX4oP0p5i7PCXkjP0H4IIsqFC9B4aB3pvc8VKudSUM70LRbHZfJJAXQzVMWuGPlxwlxxXPWrEMqLK+4frFlHKl2L3V\/ztTMYLPzw+LvYwuOeTR4dFYMlYmwibVNq2Aklezk4aCL4Ouz732jZMbD0UaKtUidxpNVPzOrnef2+5PHss6NI5AiOrrYO1SJaEtMCtYHzcQujp8\/m+ntYkIR8rY8PnjM0lmUS\/PxuzfA0kW4fRflN0Z0MhJSKd+i0LAT0jB5fLHtdyJvijMkr8aO0lMaUyn4Lh9Hsy96qeBY762HErnHz3\/KGIMmVVC2cCsakoqJK7PovDzd5CNXh2SVkJdBJsBR6\/gFRPCXKAJ93Wj4Xn5iQS47x592FMhmfK07RxImdVTWKroX7lo08YmUIbkDezNGNolMtAPrIkM9iBe9jitNbd9jzFRfoIv0BqHN50bga2M2cJJc0bk5VAXKBfCUJAy5jXO5UL4b9cH9Qt0YFaMxkb3a9Cwz6KA7jeotwts5gHkHnmPjllDXf5Z5QlgwreWR9ECzX5oxNF9w8F9Cg\/vukHIDXMAdEwGxiDXGmZ98xsEhLsbOtEfzPpZul3CQYk96jK76Bl8GMC51e+MFU8tFeTRUbs09Fr7IQp7nFct1NKbxMuP6lJjYMdCgzRQwL67LOxl\/pASsVg3qZe0ry7HXrFXAqKoUDXkX6\/x992iWuyyQlW7BPqPVqpKN4Q8iOzwswgFyOYNrr2eOFpAPbYZMv5A8\/u\/pWV9DrSkvSHeDlVhtz0lKpBv3FuqM1Bja1PAP203f\/zbVrUbjbWc4kZ1TmwMLew\/S7SjUGxW7CJbslofh+sY3KpWkStezUqJS2gj6fnSgirqhMGuqDz883sKG\/zF0Ffu2n+SWvore6nNI4\/7DTNyyCFTCqIKzC2lZXwUFW8Yk7FotnGUZoBMX0mRmYcY44dAhV8qhgg8a+cxtf5PpQ\/uGZDkdy\/p1cLbKaiuDJzkSHps"
}''';
