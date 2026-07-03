package adb

import "testing"

func TestParseCategory_Game(t *testing.T) {
	input := `  Package [com.example.game] (abc123):
    category=GAME
    categoryOverride=GAME
`
	cat := parseCategory(input)
	if cat != "GAME" {
		t.Errorf("expected GAME, got %q", cat)
	}
}

func TestParseCategory_NotGame(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    category=PRODUCTIVITY
`
	cat := parseCategory(input)
	if cat != "PRODUCTIVITY" {
		t.Errorf("expected PRODUCTIVITY, got %q", cat)
	}
}

func TestParseCategory_Empty(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    flags=[ SYSTEM ]
`
	cat := parseCategory(input)
	if cat != "" {
		t.Errorf("expected empty, got %q", cat)
	}
}

func TestParseCategory_OverrideOnly(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    categoryOverride=GAME
`
	cat := parseCategory(input)
	if cat != "GAME" {
		t.Errorf("expected GAME, got %q", cat)
	}
}

func TestParseCategory_NoCategoryField(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    versionCode=123
    targetSdk=33
`
	cat := parseCategory(input)
	if cat != "" {
		t.Errorf("expected empty, got %q", cat)
	}
}

func TestParseCategory_ColonFormat(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    category: GAME
`
	cat := parseCategory(input)
	if cat != "GAME" {
		t.Errorf("expected GAME (colon format), got %q", cat)
	}
}

func TestParseCategory_ColonWithoutSpace(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    category:GAME
`
	cat := parseCategory(input)
	if cat != "GAME" {
		t.Errorf("expected GAME (colon no space), got %q", cat)
	}
}

func TestParseCategory_OverrideColon(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    categoryOverride: GAME
`
	cat := parseCategory(input)
	if cat != "GAME" {
		t.Errorf("expected GAME (override colon), got %q", cat)
	}
}

func TestParseCategory_CategoryFirst(t *testing.T) {
	input := `  Package [com.example.app] (def456):
    category=GAME
    categoryOverride=PRODUCTIVITY
`
	cat := parseCategory(input)
	if cat != "GAME" {
		t.Errorf("expected GAME (category before override), got %q", cat)
	}
}

func TestIsKnownGame_FreeFire(t *testing.T) {
	if !IsKnownGame("com.dts.freefireth") {
		t.Error("com.dts.freefireth debería ser detectado como juego conocido")
	}
	if !IsKnownGame("com.dts.freefiremax") {
		t.Error("com.dts.freefiremax debería ser detectado como juego conocido")
	}
}

func TestIsKnownGame_ClashOfClans(t *testing.T) {
	if !IsKnownGame("com.supercell.clashofclans") {
		t.Error("com.supercell.clashofclans debería ser detectado como juego conocido")
	}
}

func TestIsKnownGame_NonGame(t *testing.T) {
	if IsKnownGame("com.whatsapp") {
		t.Error("com.whatsapp NO debería ser detectado como juego conocido")
	}
	if IsKnownGame("com.google.android.gm") {
		t.Error("Gmail NO debería ser detectado como juego conocido")
	}
}

func TestIsKnownGame_CaseInsensitive(t *testing.T) {
	if !IsKnownGame("COM.DTS.FREEFIRETH") {
		t.Error("debería ser case insensitive")
	}
}

func TestGetKnownGamePrefixes_Fallback(t *testing.T) {
	prefixes := GetKnownGamePrefixes()
	if len(prefixes) == 0 {
		t.Error("fallback local de KnownGamePrefixes no debería estar vacío")
	}
	if prefixes[0] != "com.dts." {
		t.Errorf("primer prefijo debería ser com.dts., got %s", prefixes[0])
	}
}

func TestIsGameApp_ByNameFalseByCategoryTrue(t *testing.T) {
	if IsGameApp("com.example.social", []string{}) {
		t.Error("com.example.social should not be detected as game by name")
	}
	cat := parseCategory("category=GAME")
	if cat != "GAME" {
		t.Error("category should be GAME")
	}
}
