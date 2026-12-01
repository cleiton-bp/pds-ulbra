using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pds.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddReporterRepliedNotification : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_user_notification_sounds_kind",
                table: "user_notification_sounds");

            migrationBuilder.DropCheckConstraint(
                name: "ck_notifications_kind",
                table: "notifications");

            migrationBuilder.DropCheckConstraint(
                name: "ck_notifications_report",
                table: "notifications");

            migrationBuilder.AlterTable(
                name: "notifications",
                comment: "Os avisos do sino do painel: a mencao num comentario interno, a escolha como responsavel, a resposta de quem relatou ao pedido de informacao, o endereco novo que mandou relato e os envios pausados por excesso. Cada pessoa le so os proprios, e so dos projetos em que ainda esta. Interno: nenhuma rota publica le esta tabela.",
                oldComment: "Os avisos do sino do painel: a mencao num comentario interno, a escolha como responsavel, o endereco novo que mandou relato e os envios pausados por excesso. Cada pessoa le so os proprios, e so dos projetos em que ainda esta. Interno: nenhuma rota publica le esta tabela.");

            migrationBuilder.AlterColumn<string>(
                name: "kind",
                table: "notifications",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                comment: "mention | assignment | origin_pending | reports_paused | reporter_replied. Todos so no painel: no sino, com o som que a pessoa escolheu para o tipo. origin_pending e reports_paused vao para quem administra o projeto; reporter_replied, para quem pediu a informacao e para quem esta com o card.",
                oldClrType: typeof(string),
                oldType: "character varying(20)",
                oldMaxLength: 20,
                oldComment: "mention | assignment | origin_pending | reports_paused. Todos so no painel: no sino, com o som que a pessoa escolheu para o tipo. Os dois ultimos vao para quem administra o projeto.");

            migrationBuilder.AlterColumn<long>(
                name: "actor_user_id",
                table: "notifications",
                type: "bigint",
                nullable: true,
                comment: "Quem fez: quem mencionou, ou quem escolheu o responsavel. Nulo nos avisos do projeto e na resposta de quem relatou, que nao tem usuario.",
                oldClrType: typeof(long),
                oldType: "bigint",
                oldNullable: true,
                oldComment: "Quem fez: quem mencionou, ou quem escolheu o responsavel.");

            migrationBuilder.AddCheckConstraint(
                name: "ck_user_notification_sounds_kind",
                table: "user_notification_sounds",
                sql: "kind IN ('mention', 'assignment', 'origin_pending', 'reports_paused', 'reporter_replied')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_notifications_kind",
                table: "notifications",
                sql: "kind IN ('mention', 'assignment', 'origin_pending', 'reports_paused', 'reporter_replied')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_notifications_report",
                table: "notifications",
                sql: "(kind IN ('mention', 'assignment', 'reporter_replied')) = (report_id IS NOT NULL)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Sem o tipo, os avisos e os sons dele nao cabem nas restricoes de antes.
            migrationBuilder.Sql("DELETE FROM notifications WHERE kind = 'reporter_replied';");
            migrationBuilder.Sql("DELETE FROM user_notification_sounds WHERE kind = 'reporter_replied';");

            migrationBuilder.DropCheckConstraint(
                name: "ck_user_notification_sounds_kind",
                table: "user_notification_sounds");

            migrationBuilder.DropCheckConstraint(
                name: "ck_notifications_kind",
                table: "notifications");

            migrationBuilder.DropCheckConstraint(
                name: "ck_notifications_report",
                table: "notifications");

            migrationBuilder.AlterTable(
                name: "notifications",
                comment: "Os avisos do sino do painel: a mencao num comentario interno, a escolha como responsavel, o endereco novo que mandou relato e os envios pausados por excesso. Cada pessoa le so os proprios, e so dos projetos em que ainda esta. Interno: nenhuma rota publica le esta tabela.",
                oldComment: "Os avisos do sino do painel: a mencao num comentario interno, a escolha como responsavel, a resposta de quem relatou ao pedido de informacao, o endereco novo que mandou relato e os envios pausados por excesso. Cada pessoa le so os proprios, e so dos projetos em que ainda esta. Interno: nenhuma rota publica le esta tabela.");

            migrationBuilder.AlterColumn<string>(
                name: "kind",
                table: "notifications",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                comment: "mention | assignment | origin_pending | reports_paused. Todos so no painel: no sino, com o som que a pessoa escolheu para o tipo. Os dois ultimos vao para quem administra o projeto.",
                oldClrType: typeof(string),
                oldType: "character varying(20)",
                oldMaxLength: 20,
                oldComment: "mention | assignment | origin_pending | reports_paused | reporter_replied. Todos so no painel: no sino, com o som que a pessoa escolheu para o tipo. origin_pending e reports_paused vao para quem administra o projeto; reporter_replied, para quem pediu a informacao e para quem esta com o card.");

            migrationBuilder.AlterColumn<long>(
                name: "actor_user_id",
                table: "notifications",
                type: "bigint",
                nullable: true,
                comment: "Quem fez: quem mencionou, ou quem escolheu o responsavel.",
                oldClrType: typeof(long),
                oldType: "bigint",
                oldNullable: true,
                oldComment: "Quem fez: quem mencionou, ou quem escolheu o responsavel. Nulo nos avisos do projeto e na resposta de quem relatou, que nao tem usuario.");

            migrationBuilder.AddCheckConstraint(
                name: "ck_user_notification_sounds_kind",
                table: "user_notification_sounds",
                sql: "kind IN ('mention', 'assignment', 'origin_pending', 'reports_paused')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_notifications_kind",
                table: "notifications",
                sql: "kind IN ('mention', 'assignment', 'origin_pending', 'reports_paused')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_notifications_report",
                table: "notifications",
                sql: "(kind IN ('mention', 'assignment')) = (report_id IS NOT NULL)");
        }
    }
}
