using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pds.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddWidgetLauncherMovable : Migration
    {
        // Quem visita pode arrastar o botao, se o projeto deixar. As linhas que ja existem
        // nascem desligadas, o padrao de WidgetSettingsDefaults: nenhum botao passa a se
        // mexer sem o cliente escolher.
        //
        // O DEFAULT so serve para preencher essas linhas, e sai logo depois, como em
        // AddWidgetAppearance: os padroes moram uma vez, no codigo.

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "launcher_movable",
                table: "project_widget_settings",
                type: "boolean",
                nullable: false,
                defaultValue: false,
                comment: "Quem visita pode arrastar o botao para a lateral e a altura que preferir; o navegador dela guarda o lugar.");

            migrationBuilder.Sql(
                "ALTER TABLE project_widget_settings ALTER COLUMN launcher_movable DROP DEFAULT;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "launcher_movable",
                table: "project_widget_settings");
        }
    }
}
