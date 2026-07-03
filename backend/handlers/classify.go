package handlers

import (
	"net/http"
	"strings"

	"github.com/android-manager/backend/adb"
	"github.com/gin-gonic/gin"
)

func (h *Handler) GetAppClassification(c *gin.Context) {
	var body struct {
		Package string `json:"package"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.Package == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "package is required"})
		return
	}

	serial := h.ResolveSerial()
	if serial == "" {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "no device connected"})
		return
	}

	category, err := adb.GetAppGameCategory(h.AdbPath, serial, body.Package)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
		return
	}

	perms, _ := adb.GetAppPermissions(h.AdbPath, serial, body.Package)
	notifDisabled, _ := adb.GetNotificationStatus(h.AdbPath, serial, body.Package)

	c.JSON(http.StatusOK, gin.H{
		"package":               body.Package,
		"category":              category,
		"category_is_game":      category == "GAME",
		"is_game":               adb.IsGameApp(body.Package, perms),
		"is_known_game":         adb.IsKnownGame(body.Package),
		"permissions":           perms,
		"notifications_disabled": notifDisabled,
	})
}

func (h *Handler) GetDumpsysRaw(c *gin.Context) {
	pkg := c.Query("package")
	if pkg == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "package query param required"})
		return
	}
	serial := h.ResolveSerial()
	if serial == "" {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "no device connected"})
		return
	}
	out, err := adb.GetAppDumpsysRaw(h.AdbPath, serial, pkg)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
		return
	}
	cat, _ := adb.GetAppGameCategory(h.AdbPath, serial, pkg)
	lines := strings.Split(out, "\n")
	var catLines []string
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.Contains(trimmed, "category") || strings.Contains(trimmed, "Category") {
			catLines = append(catLines, trimmed)
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"package":        pkg,
		"category":       cat,
		"category_lines": catLines,
	})
}

