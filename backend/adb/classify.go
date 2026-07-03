package adb

import (
	"strings"
)

var knownGamePrefixes = []string{
	"com.dts.",              // Free Fire (Garena)
	"com.supercell.",        // Clash of Clans, Clash Royale, Brawl Stars
	"com.tencent.",          // PUBG Mobile, Call of Duty Mobile
	"com.mojang.",           // Minecraft
	"com.rovio.",            // Angry Birds
	"com.king.",             // Candy Crush
	"com.activision.",       // Call of Duty Mobile
	"com.ea.games.",         // EA games
	"com.gameloft.",         // Gameloft games
	"com.epicgames.",        // Fortnite
	"com.rockstargames.",    // Rockstar
	"com.niantic.",          // Pokemon Go
	"com.zynga.",            // Zynga games
	"com.playrix.",          // Gardenscapes, Homescapes
	"com.innogames.",        // Forge of Empires
	"com.machinezone.",      // Game of War
	"com.midasplayer.app.",  // King.com legacy
	"com.turner.",           // Cartoon Network games
	"com.wb.goog.",          // Warner Bros games
	"com.nintendo.zara.",    // Nintendo
	"com.nintendo.",         // Nintendo
	"com.sega.",             // Sega
	"com.kiloo.",            // Subway Surfers
	"com.sybogames.",        // SYBO (Subway Surfers)
	"com.ubisoft.",          // Ubisoft
	"com.capcom.",           // Capcom
	"com.konami.",           // Konami
	"com.bandainamco.",      // Bandai Namco
	"com.square_enix.",      // Square Enix
	"com.sekibun.",          // Sekibun (juegos)
	"com.direwolfdigital.",  // Dire Wolf Digital
	"com.hutchgames.",       // Hutch Games
	"com.robotentertainment.", // Robot Entertainment
	"com.irongames.",        // Iron Games
	"com.codemasters.",      // Codemasters (racing games)
	"com.paradoxplaza.",     // Paradox Interactive
	"com.frontierdevelopers.", // Frontier Developments
	"com.reliancegames.",    // Reliance Games
	"com.noodlecake.",       // Noodlecake Studios
	"com.butterfly.",        // Butterfly (juegos varios)
	"com.halfbrick.",        // Halfbrick (Fruit Ninja, Jetpack Joyride)
	"com.mediocre.",         // Mediocre (Smash Hit, PinOut)
	"com.ustwo.",            // ustwo (Monument Valley)
	"com.mtvn.",             // MTV games
	"com.pikpok.",           // PikPok games
	"com.naturalmotion.",    // NaturalMotion
	"com.miniclip.",         // Miniclip (8 Ball Pool)
	"com.storm8.",           // Storm8 games
	"com.spilgames.",        // Spil Games
	"com.budgestudios.",     // Budge Studios (kids games)
	"com.tocaboca.",         // Toca Boca
	"com.sinyee.",           // BabyBus (kids games)
	"com.disney.",           // Disney games
	"com.bigfishgames.",     // Big Fish Games
	"com.mattel.",           // Mattel games
	"com.hasbro.",           // Hasbro games
	"com.playgendary.",      // Playgendary (Kick the Buddy)
	"com.saygames.",         // SayGames
	"com.voodoo.",           // Voodoo (hyper-casual)
	"com.ketchapp.",         // Ketchapp
	"com.goodjobgames.",     // Good Job Games
	"com.fungames.",         // Fun Games for Free
	"com.supersonic.",       // Supersonic Studios
	"com.applovin.",         // AppLovin (game studio)
	"com.lionstudios.",      // Lion Studios
	"com.azurgames.",        // Azur Games
	"com.huuugegames.",      // Huuuge Games
	"com.igg.android.",      // IGG games
	"com.netease.",          // NetEase
	"com.miHoYo.",           // miHoYo (Genshin Impact)
	"com.HoYoverse.",        // HoYoverse (Genshin Impact, Honkai)
	"com.riotgames.",        // Riot Games (League of Legends: Wild Rift)
	"com.blizzard.",         // Blizzard
	"com.valvesoftware.",    // Valve
	"com.elex.",             // Elex (Last Shelter)
	"com.funplus.",          // FunPlus (State of Survival)
	"com.ikonggames.",       // IKong games
	"com.moonactive.",       // Moon Active (Coin Master)
	"com.centurygame.",      // Century Game
	"com.lilithgame.",       // Lilith Games (AFK Arena, Rise of Kingdoms)
	"com.firstfun.",         // FirstFun
	"com.crazygame.",        // CrazyGame
	"com.onefall.",           // OneFall games
	"com.nexters.",          // Nexters (Hero Wars)
}

func IsKnownGame(pkg string) bool {
	p := strings.ToLower(pkg)
	for _, prefix := range GetKnownGamePrefixes() {
		if strings.HasPrefix(p, prefix) {
			return true
		}
	}
	return false
}

func parseCategory(dumpsysOutput string) string {
	for _, line := range strings.Split(dumpsysOutput, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "categoryOverride=") {
			return strings.TrimPrefix(trimmed, "categoryOverride=")
		}
		if strings.HasPrefix(trimmed, "categoryOverride:") {
			val := strings.TrimSpace(strings.TrimPrefix(trimmed, "categoryOverride:"))
			if val != "" {
				return val
			}
		}
		if strings.HasPrefix(trimmed, "category=") {
			return strings.TrimPrefix(trimmed, "category=")
		}
		if strings.HasPrefix(trimmed, "category:") {
			val := strings.TrimSpace(strings.TrimPrefix(trimmed, "category:"))
			if val != "" {
				return val
			}
		}
	}
	return ""
}

func GetAppGameCategory(adbPath string, serial string, pkg string) (string, error) {
	out, err := runADB(adbPath, "-s", serial, "shell", "dumpsys", "package", pkg)
	if err != nil {
		return "", err
	}
	return parseCategory(out), nil
}

func GetAppDumpsysRaw(adbPath string, serial string, pkg string) (string, error) {
	out, err := runADB(adbPath, "-s", serial, "shell", "dumpsys", "package", pkg)
	if err != nil {
		return "", err
	}
	return out, nil
}

