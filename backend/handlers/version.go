package handlers

import (
	"net/http"

	"github.com/android-manager/backend/version"
	"github.com/gin-gonic/gin"
)

// GetVersion expone la versión actual del backend y la última disponible en el Worker.
// Usa VersionCache (background poll cada 15 min). Si no hay cache configurado (modo dev),
// retorna current="dev", latest="dev", update_available=false.
// El frontend usa este endpoint para la campanita de notificación de actualizaciones.
func (h *Handler) GetVersion(c *gin.Context) {
	if h.VersionCache == nil {
		c.JSON(http.StatusOK, gin.H{
			"current":         "dev",
			"latest":          "dev",
			"update_available": false,
			"check_failed":     false,
		})
		return
	}
	info := h.VersionCache.Get()
	c.JSON(http.StatusOK, gin.H{
		"current":          info.Current,
		"latest":           info.Latest,
		"download_url":     info.DownloadURL,
		"changelog":        info.Changelog,
		"notes_es":         info.NotesES,
		"notes_en":         info.NotesEN,
		"update_available": version.HasUpdate(info),
		"check_failed":     info.CheckFailed,
	})
}
