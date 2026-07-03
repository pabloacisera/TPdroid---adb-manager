package handlers

import (
	"net/http"

	"github.com/android-manager/backend/adb"
	"github.com/gin-gonic/gin"
)

// GetDefinitions retorna las listas de detección (exclusiones de juegos, keywords de ads,
// segmentos de game detection, engines) desde el cache remoto del Worker.
// Los datos se fetchan al startup y se cachean con atomic.Value; si el Worker no responde,
// se usa el fallback hardcodeado en adb/definitions.go.
func (h *Handler) GetDefinitions(c *gin.Context) {
	defs := adb.GetDefinitions()
	c.JSON(http.StatusOK, defs)
}
